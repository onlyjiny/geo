import { NextResponse, type NextRequest } from "next/server";
import { checkPerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ACTIVE, estimate, trigger, type Scope } from "@/lib/runs";

/** Active run with per-engine progress (polled by the run panel). */
export async function GET() {
  const db = sql();
  const [run] = await db`select * from runs where status = any(${ACTIVE}) order by id desc limit 1`;
  const [last] = await db`select id, status, finished_at from runs order by id desc limit 1`;
  if (!run) return NextResponse.json({ run: null, last: last ?? null });
  const engines = await db`
    select r.engine_code, e.label, count(*)::int as done,
           count(*) filter (where r.status = 'error')::int as failed
    from responses r join engines e on e.code = r.engine_code
    where r.run_id = ${run.id} group by 1, 2, e.sort_order order by e.sort_order`;
  return NextResponse.json({ run, engines, last });
}

/** Manual run (FR-COL-08): checks budget and duplicates, records, then starts the worker. */
export async function POST(req: NextRequest) {
  const who = await checkPerm("runs.execute");
  if ("error" in who) return NextResponse.json({ error: who.error }, { status: who.status });
  const body = await req.json().catch(() => ({}));
  const scope: Scope = ["core", "explore", "selected"].includes(body.scope) ? body.scope : "core";
  const promptIds: number[] = Array.isArray(body.promptIds) ? body.promptIds.map(Number).filter(Boolean) : [];
  if (scope === "selected" && promptIds.length === 0) {
    return NextResponse.json({ error: "선택한 프롬프트가 없습니다." }, { status: 400 });
  }
  const official = scope === "core" && body.official !== false;
  const user = who.login;
  const est = await estimate(scope, promptIds);
  if (est.calls === 0) return NextResponse.json({ error: "켜진 엔진이 없거나 프롬프트가 없습니다." }, { status: 400 });
  if (est.overBudget) {
    return NextResponse.json({ error: "이번 달 사용 한도를 넘습니다.", estimate: est }, { status: 402 });
  }

  const db = sql();
  const run = await db.begin(async (tx) => {
    await tx`lock table runs in share row exclusive mode`;
    await tx`update runs set status = 'failed', error = 'timed out', finished_at = now()
             where status in ('running', 'cancel_requested') and started_at < now() - interval '4 hours'`;
    const [busy] = await tx`select id from runs where status = any(${ACTIVE}) limit 1`;
    if (busy) return { busy: busy.id as number };
    const [row] = await tx`
      insert into runs (project_id, run_type, scope, official, requested_by, prompt_ids, samples, est_cost_usd)
      values (1, 'manual', ${scope}, ${official}, ${user}, ${scope === "selected" ? promptIds : null},
              ${est.samples}, ${est.costUsd})
      returning id`;
    await tx`insert into audit_log (actor, action, detail)
             values (${user}, 'run.create', ${tx.json({ run_id: row.id, type: "manual", scope, official })})`;
    return { id: row.id as number };
  });
  if ("busy" in run) {
    return NextResponse.json({ error: `수집 #${run.busy}이(가) 이미 실행 중입니다.` }, { status: 409 });
  }

  try {
    const via = await trigger(run.id);
    return NextResponse.json({ id: run.id, via, estimate: est });
  } catch (e) {
    await db`update runs set status = 'failed', error = ${String(e)}, finished_at = now() where id = ${run.id}`;
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
