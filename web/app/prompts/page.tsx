import Link from "next/link";
import { connection } from "next/server";
import { PromptTable, type PromptRow } from "@/components/PromptTable";
import { allowed } from "@/lib/auth";
import { sql } from "@/lib/db";
import { latestOfficialRun } from "@/lib/queries";

const TABS = [
  { v: "core", l: "핵심 세트" },
  { v: "explore", l: "탐색 세트" },
  { v: "deleted", l: "삭제됨" },
];

export default async function Prompts({ searchParams }: { searchParams: Promise<{ set?: string; msg?: string }> }) {
  await connection();
  const canEdit = await allowed("prompts.edit");
  const sp = await searchParams;
  const set = TABS.some((t) => t.v === sp.set) ? sp.set! : "core";
  const run = await latestOfficialRun();
  const engines = await sql()`select code, label from engines where enabled order by sort_order`;
  const counts = await sql()`
    select case when deleted_at is not null then 'deleted' else set_type end as k, count(*)::int as n
    from prompts where project_id = 1 group by 1`;
  const count = (k: string) => counts.find((c) => c.k === k)?.n ?? 0;
  const prompts = set === "deleted"
    ? await sql()`
        select id, text, product_group, intent, importance::float as importance, active, null as rates
        from prompts where project_id = 1 and deleted_at is not null order by deleted_at desc`
    : await sql()`
        select p.id, p.text, p.product_group, p.intent, p.importance::float as importance, p.active,
               (select json_object_agg(x.engine_code, x.rate) from (
                  select r.engine_code, avg(a.own_mentioned::int)::float as rate
                  from responses r join analyses a on a.response_id = r.id
                  where r.prompt_id = p.id and r.run_id = ${run?.id ?? 0}
                  group by r.engine_code) x) as rates
        from prompts p where p.project_id = 1 and p.set_type = ${set} and p.deleted_at is null
        order by p.active desc, p.product_group, p.id`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>프롬프트 · 측정 세트</h1>
          <div className="sub">
            {set === "deleted"
              ? "삭제한 프롬프트입니다. 과거 수집 결과는 남아 있고, 선택해 복원할 수 있습니다."
              : `셀 값 = 최근 공식 수집${run ? ` #${run.id}` : ""}에서 자사가 언급된 비율 (샘플 평균)`}
          </div>
        </div>
        <div className="row">
          {TABS.map((t) => (
            <Link key={t.v} className={`btn${set === t.v ? " primary" : ""}`} href={t.v === "core" ? "/prompts" : `/prompts?set=${t.v}`}>
              {t.l} {count(t.v)}
            </Link>
          ))}
          {canEdit && <Link className="btn primary" href={`/prompts/new${set === "explore" ? "?set=explore" : ""}`}>+ 프롬프트 추가</Link>}
        </div>
      </div>
      {sp.msg && <div className="notice" style={{ marginBottom: 10 }}>{sp.msg}</div>}
      <PromptTable
        key={set}
        rows={prompts as unknown as PromptRow[]}
        engines={engines.map((e) => ({ code: e.code as string, label: e.label as string }))}
        set={set}
        canEdit={canEdit}
        canRun={await allowed("runs.execute")}
      />
    </>
  );
}
