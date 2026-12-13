import { spawn } from "node:child_process";
import path from "node:path";
import { sql } from "./db";

export const ACTIVE = ["queued", "running", "cancel_requested"];
const SAMPLES = Number(process.env.SAMPLES ?? 3);
const MONTHLY_BUDGET = Number(process.env.MONTHLY_BUDGET_USD ?? 100);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 4);
const SECONDS_PER_CALL = 25; // rough average incl. web search

export type Scope = "core" | "explore" | "selected";

export async function estimate(scope: Scope, promptIds: number[] = []) {
  const db = sql();
  const [{ prompts }] =
    scope === "selected"
      ? await db`select count(*)::int as prompts from prompts where id = any(${promptIds}) and active`
      : await db`select count(*)::int as prompts from prompts where set_type = ${scope} and active`;
  const engines = await db`select code, label, unit_cost_usd::float as unit from engines where enabled order by sort_order`;
  const calls = prompts * engines.length * SAMPLES;
  const cost = engines.reduce((s, e) => s + e.unit * prompts * SAMPLES, 0);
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
    minutes: Math.ceil((calls * SECONDS_PER_CALL) / CONCURRENCY / 60),
    monthUsedUsd: used,
    monthBudgetUsd: MONTHLY_BUDGET,
    overBudget: used + cost > MONTHLY_BUDGET,
  };
}

/** Start the worker for a queued run: GitHub Actions in the cloud, a child process locally. */
export async function trigger(runId: number): Promise<string> {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO; // "owner/name"
  if (token && repo) {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/collect.yml/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main", inputs: { run_id: String(runId) } }),
    });
    if (!res.ok) throw new Error(`GitHub dispatch failed: ${res.status} ${await res.text()}`);
    return "github";
  }
  if (process.env.LOCAL_WORKER === "1") {
    const base = process.cwd();
    const cwd = path.basename(base) === "web" ? path.resolve(base, "../worker") : path.resolve(base, "worker");
    const child = spawn("uv", ["run", "geo-worker", "run", "--run-id", String(runId)], {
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
