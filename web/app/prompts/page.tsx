import Link from "next/link";
import { connection } from "next/server";
import { sql } from "@/lib/db";
import { num, pct } from "@/lib/format";
import { latestOfficialRun } from "@/lib/queries";

export default async function Prompts({ searchParams }: { searchParams: Promise<{ set?: string }> }) {
  await connection();
  const set = (await searchParams).set === "explore" ? "explore" : "core";
  const run = await latestOfficialRun();
  const engines = await sql()`select code, label from engines where enabled order by sort_order`;
  const prompts = await sql()`
    select p.id, p.text, p.product_group, p.intent, p.importance::float as importance,
           (select json_object_agg(x.engine_code, x.rate) from (
              select r.engine_code, avg(a.own_mentioned::int)::float as rate
              from responses r join analyses a on a.response_id = r.id
              where r.prompt_id = p.id and r.run_id = ${run?.id ?? 0}
              group by r.engine_code) x) as rates
    from prompts p where p.set_type = ${set} and p.active order by p.product_group, p.id`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>프롬프트 · 측정 세트</h1>
          <div className="sub">셀 값 = 최근 공식 수집{run ? ` #${run.id}` : ""}에서 자사가 언급된 비율 (샘플 평균)</div>
        </div>
        <div className="row">
          <Link className={`btn${set === "core" ? " primary" : ""}`} href="/prompts">핵심 세트</Link>
          <Link className={`btn${set === "explore" ? " primary" : ""}`} href="/prompts?set=explore">탐색 세트</Link>
        </div>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>프롬프트</th><th>상품군</th><th>유형</th><th className="num">중요도</th>
              {engines.map((e) => <th key={e.code} className="num">{e.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {prompts.map((p) => (
              <tr key={p.id}>
                <td style={{ minWidth: 260 }}><Link href={`/prompts/${p.id}`}>{p.text}</Link></td>
                <td className="sub" style={{ whiteSpace: "nowrap" }}>{p.product_group}</td>
                <td className="sub" style={{ whiteSpace: "nowrap" }}>{p.intent}</td>
                <td className="num">{num(p.importance)}</td>
                {engines.map((e) => {
                  const v = p.rates?.[e.code];
                  const tone = v === undefined ? "" : v >= 0.67 ? "green" : v > 0 ? "amber" : "red";
                  return (
                    <td key={e.code} className="num">
                      {v === undefined ? <span className="muted">–</span> : <span className={`badge ${tone}`}>{pct(v)}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
