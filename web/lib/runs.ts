import { spawn } from "node:child_process";
import path from "node:path";
import { sql } from "./db";
import { routeOf } from "./engines";
import { effective } from "./settings";

export const ACTIVE = ["queued", "running", "cancel_requested"];
const SECONDS_PER_CALL = 25; // rough average incl. web search
const ASKS_AT_ONCE = 3; // questions a one-by-one provider works on together (worker runner.py)

export type Scope = "core" | "explore" | "selected";

export async function estimate(scope: Scope, promptIds: number[] = []) {
  const db = sql();
  const s = await effective();
  const SAMPLES = Number(s.SAMPLES) || 3;
  const MONTHLY_BUDGET = Number(s.MONTHLY_BUDGET_USD) || 100;
  const [{ prompts }] =
    scope === "selected"
      ? await db`select count(*)::int as prompts from prompts where id = any(${promptIds}) and deleted_at is null`
      : await db`select count(*)::int as prompts from prompts where set_type = ${scope} and active and deleted_at is null`;
  const CONCURRENCY = Number(s.CONCURRENCY) || 4;
  const engines = await db`select code, label, adapter, provider, samples, unit_cost_usd::float as unit from engines where enabled order by sort_order`;
  const per = (e: (typeof engines)[number]) => prompts * (e.samples ?? SAMPLES); // engine samples override the default
  const calls = engines.reduce((n, e) => n + per(e), 0);
  // Providers such as Honeyb ask one question on all their engines at once and run beside the other calls.
  const asked = s.MOCK_MODE === "1" ? [] : engines.filter((e) => routeOf({ adapter: e.adapter, provider: e.provider }, s.WEB_PROVIDER)?.provider?.askMinutes);
  const askMinutes = asked.reduce((most, e) => {
    const each = routeOf({ adapter: e.adapter, provider: e.provider }, s.WEB_PROVIDER)!.provider!.askMinutes!;
    return Math.max(most, (Math.ceil(per(e) / ASKS_AT_ONCE)) * each);
  }, 0);
  const others = calls - asked.reduce((n, e) => n + per(e), 0);
  const cost = s.MOCK_MODE === "1" ? 0 : engines.reduce((sum, e) => sum + e.unit * per(e), 0);
  const [{ used }] = await db`
    select coalesce(sum(cost_usd), 0)::float as used from runs
    where created_at >= date_trunc('month', now() at time zone 'Asia/Seoul')`;
  return {
    scope,
    prompts,
    engines: engines.map((e) => e.label),
    samples: SAMPLES,
    calls,
    costUsd: cost,
    minutes: Math.ceil(Math.max(askMinutes, (others * SECONDS_PER_CALL) / CONCURRENCY / 60)),
    monthUsedUsd: used,
    monthBudgetUsd: MONTHLY_BUDGET,
    mock: s.MOCK_MODE === "1",
    overBudget: used + cost > MONTHLY_BUDGET,
  };
}

/** Start the worker for a queued run: GitHub Actions in the cloud, a child process locally. */
export async function triggerMode(): Promise<"github" | "local" | "none"> {
  const s = await effective();
  if (s.GITHUB_TOKEN && s.GITHUB_REPO) return "github";
  return process.env.LOCAL_WORKER === "1" ? "local" : "none";
}

export async function trigger(runId: number): Promise<string> {
  return start("collect.yml", { run_id: String(runId) }, ["run", "--run-id", String(runId)]);
}

/** Start the site audit worker (.github/workflows/audit.yml, or `geo-worker audit` locally). */
export async function triggerAudit(auditId: number): Promise<string> {
  return start("audit.yml", { audit_id: String(auditId) }, ["audit", "--audit-id", String(auditId)]);
}

async function start(workflow: string, inputs: Record<string, string>, args: string[]): Promise<string> {
  const s = await effective();
  const token = s.GITHUB_TOKEN;
  const repo = s.GITHUB_REPO; // "owner/name"
  if (token && repo) {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main", inputs }),
    });
    if (!res.ok) throw new Error(`GitHub dispatch failed: ${res.status} ${await res.text()}`);
    return "github";
  }
  if (process.env.LOCAL_WORKER === "1") {
    const base = process.cwd();
    const cwd = path.basename(base) === "web" ? path.resolve(base, "../worker") : path.resolve(base, "worker");
    const child = spawn("uv", ["run", "geo-worker", ...args], {
      cwd,
      detached: true,
      stdio: "ignore",
      env: process.env,
    });
    child.unref();
    return "local";
  }
  return "none";
}
