"use server";

import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { triggerAudit } from "@/lib/runs";

/** Queue a site audit and start the worker. Same permission as starting a collection. */
export async function startAudit(): Promise<void> {
  const login = await requirePerm("runs.execute");
  const db = sql();
  const res = await db.begin(async (tx) => {
    await tx`lock table audits in share row exclusive mode`;
    await tx`update audits set status = 'failed', error = 'timed out', finished_at = now()
             where status in ('queued', 'running') and created_at < now() - interval '1 hour'`;
    const [busy] = await tx`select id from audits where status in ('queued', 'running') limit 1`;
    if (busy) return { id: busy.id as number, busy: true };
    const [own] = await tx`select domains from brands where project_id = 1 and is_own limit 1`;
    if (!own?.domains?.length) return { error: "자사 브랜드에 도메인이 없습니다. 설정 › 브랜드 엔터티에서 넣어 주세요." };
    const [row] = await tx`insert into audits (project_id, requested_by) values (1, ${login}) returning id`;
    await tx`insert into audit_log (actor, action, detail) values (${login}, 'audit.create', ${tx.json({ audit_id: row.id })})`;
    return { id: row.id as number, busy: false };
  });
  if ("error" in res) redirect(`/audit?error=${encodeURIComponent(String(res.error))}`);
  if (!res.busy) {
    try {
      const via = await triggerAudit(res.id);
      if (via === "none") {
        await db`update audits set status = 'failed', finished_at = now(),
                 error = '워커를 시작할 방법이 없습니다 (GitHub 연동 또는 LOCAL_WORKER=1 필요)' where id = ${res.id}`;
      }
    } catch (e) {
      await db`update audits set status = 'failed', error = ${String(e)}, finished_at = now() where id = ${res.id}`;
    }
  }
  redirect(`/audit?id=${res.id}`);
}
