import { connection } from "next/server";
import { Bar } from "@/components/Trend";
import { sql } from "@/lib/db";
import { num, pct } from "@/lib/format";
import { brandMetrics, latestOfficialRun } from "@/lib/queries";

export default async function Competition() {
  await connection();
  const run = await latestOfficialRun();
  if (!run) return <><h1>경쟁 분석</h1><div className="card" style={{ marginTop: 16 }}>공식 수집 결과가 없습니다.</div></>;
  const brands = await brandMetrics(run.id);
  const maxSov = Math.max(...brands.map((b) => b.sov), 0.0001);
  // Who appears first in each engine (share of answers where the brand is mentioned first).
  const firsts = await sql()`
    select e.label, b->>'name' as name, count(*)::int as n
    from responses r join analyses a on a.response_id = r.id
    join engines e on e.code = r.engine_code
    cross join lateral jsonb_array_elements(a.brands) b
    where r.run_id = ${run.id} and (b->>'position')::int = 1
    group by e.label, e.sort_order, b->>'name' order by e.sort_order, n desc`;
  const byEngine = new Map<string, { name: string; n: number }[]>();
  for (const f of firsts) byEngine.set(f.label, [...(byEngine.get(f.label) ?? []), { name: f.name, n: f.n }]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>경쟁 분석</h1>
          <div className="sub">공식 수집 #{run.id} · 핵심 세트 기준</div>
        </div>
      </div>
      <div className="stack">
        <div className="card">
          <h2>브랜드별 점유율</h2>
          <table>
            <thead>
              <tr><th>브랜드</th><th>SOV (위치 가중)</th><th className="num">SOV</th><th className="num">언급률</th><th className="num">평균 순위</th></tr>
            </thead>
            <tbody>
              {brands.map((b) => (
                <tr key={b.name}>
                  <td>{b.is_own ? <b>{b.name} (자사)</b> : b.name}</td>
                  <td style={{ width: "40%" }}><Bar value={b.sov / maxSov} own={b.is_own} /></td>
                  <td className="num">{pct(b.sov, 1)}</td>
                  <td className="num">{pct(b.mention_rate)}</td>
                  <td className="num">{num(b.avg_position)}위</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>엔진별 가장 먼저 언급되는 브랜드</h2>
          <table>
            <tbody>
              {[...byEngine.entries()].map(([engine, list]) => (
                <tr key={engine}>
                  <td style={{ width: 200 }}>{engine}</td>
                  <td>
                    {list.slice(0, 4).map((x, i) => (
                      <span key={x.name} className={`badge${x.name === brands.find((b) => b.is_own)?.name ? " green" : ""}`} style={{ marginRight: 6 }}>
                        {i + 1}. {x.name} {x.n}회
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
