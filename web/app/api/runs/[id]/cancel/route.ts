import { NextResponse } from "next/server";
import { checkPerm } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const who = await checkPerm("runs.execute");
  if ("error" in who) return NextResponse.json({ error: who.error }, { status: who.status });
  const id = Number((await ctx.params).id);
  const user = who.login;
  const db = sql();
  // A queued run that no worker picked up yet is canceled at once; a running one stops after its current calls.
  const rows = await db`
    update runs set status = case when status = 'queued' then 'canceled' else 'cancel_requested' end,
                    finished_at = case when status = 'queued' then now() else finished_at end
    where id = ${id} and status in ('queued', 'running')
    returning status`;
  if (rows.length === 0) return NextResponse.json({ error: "취소할 수 있는 상태가 아닙니다." }, { status: 409 });
  await db`insert into audit_log (actor, action, detail) values (${user}, 'run.cancel', ${db.json({ run_id: id })})`;
  return NextResponse.json({ status: rows[0].status });
}
