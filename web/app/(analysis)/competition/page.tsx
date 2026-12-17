import Link from "next/link";
import { connection } from "next/server";
import { Bar } from "@/components/Trend";
import { sql } from "@/lib/db";
import { num, pct } from "@/lib/format";
import { brandMetrics, latestOfficialRun } from "@/lib/queries";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function Competition({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const run = await latestOfficialRun();
  if (!run) return <><h1>경쟁 분석</h1><div className="card" style={{ marginTop: 16 }}>공식 수집 결과가 없습니다.</div></>;
  const brands = await brandMetrics(run.id);
  const maxSov = Math.max(...brands.map((b) => b.sov), 0.0001);
  // Who appears first in each engine (share of answers where the brand is mentioned first).
  const firsts = await sql()`
    select e.code, e.label, b->>'name' as name, (b->>'brand_id')::int as brand_id, count(*)::int as n
    from responses r join analyses a on a.response_id = r.id
    join engines e on e.code = r.engine_code
    cross join lateral jsonb_array_elements(a.brands) b
    where r.run_id = ${run.id} and (b->>'position')::int = 1
    group by e.code, e.label, e.sort_order, b->>'name', b->>'brand_id' order by e.sort_order, n desc`;
  const byEngine = new Map<string, { label: string; list: { name: string; brand_id: number; n: number }[] }>();
  for (const f of firsts) {
    const g = byEngine.get(f.code) ?? { label: f.label as string, list: [] as { name: string; brand_id: number; n: number }[] };
    g.list.push({ name: f.name, brand_id: f.brand_id, n: f.n });
    byEngine.set(f.code, g);
  }

  const brandId = Number(one(sp.brand)) || null;
  const engine = one(sp.engine) || null;
  const selected = brandId ? brands.find((b) => b.brand_id === brandId) : null;
  const ownName = brands.find((b) => b.is_own)?.name;
  const link = (id: number, eng?: string | null) =>
    `/competition?brand=${id}${eng ? `&engine=${encodeURIComponent(eng)}` : ""}#mentions`;

  // Prompts in which the selected brand was mentioned in this run.
  const s = sql();
  const rows = selected
    ? await s`
        select p.id, p.text, p.product_group, p.intent,
               count(*)::int as answers,
               count(*) filter (where m.pos is not null)::int as mentioned,
               count(*) filter (where m.pos = 1)::int as first,
               avg(m.pos)::float as avg_pos,
               count(*) filter (where m.pos is not null and a.own_mentioned)::int as with_own,
               array_agg(distinct e.label) filter (where m.pos is not null) as engines,
               (array_agg(r.engine_code order by m.pos nulls last, e.sort_order))[1] as top_engine
        from responses r join analyses a on a.response_id = r.id
        join prompts p on p.id = r.prompt_id
        join engines e on e.code = r.engine_code
        left join lateral (
          select min((b->>'position')::int) as pos from jsonb_array_elements(a.brands) b
          where (b->>'brand_id')::int = ${selected.brand_id}
        ) m on true
        where r.run_id = ${run.id} and r.status = 'ok'
          ${engine ? s`and r.engine_code = ${engine}` : s``}
        group by p.id, p.text, p.product_group, p.intent
        having count(*) filter (where m.pos is not null) > 0
        order by count(*) filter (where m.pos is not null)::float / count(*) desc, avg(m.pos), p.id`
    : [];
  const engineLabel = engine ? byEngine.get(engine)?.label ?? engine : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>경쟁 분석</h1>
          <div className="sub">공식 수집 #{run.id} · 핵심 세트 기준 · 브랜드를 누르면 언급된 프롬프트를 봅니다</div>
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
                  <td>
                    <Link href={link(b.brand_id)}>{b.is_own ? <b>{b.name} (자사)</b> : b.name}</Link>
                  </td>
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
              {[...byEngine.entries()].map(([code, { label, list }]) => (
                <tr key={code}>
                  <td style={{ width: 200 }}>{label}</td>
                  <td>
                    {list.slice(0, 4).map((x, i) => {
                      const active = x.brand_id === brandId && code === engine;
                      return (
                        <Link
                          key={x.name}
                          href={link(x.brand_id, code)}
                          className={`badge${x.name === ownName ? " green" : ""}`}
                          style={{ marginRight: 6, outline: active ? "2px solid currentColor" : undefined }}
                          title={`${label}에서 ${x.name}이(가) 언급된 프롬프트 보기`}
                        >
                          {i + 1}. {x.name} {x.n}회
                        </Link>
                      );
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {brandId && (
          <div className="card" id="mentions">
            {!selected ? (
              <div>이번 수집에서 해당 브랜드의 지표가 없습니다.</div>
            ) : (
              <>
                <div className="page-head" style={{ marginBottom: 8 }}>
                  <h2 style={{ margin: 0 }}>
                    {selected.name}{selected.is_own ? " (자사)" : ""} 언급 프롬프트 · {engineLabel ?? "전체 엔진"}
                  </h2>
                  <div className="sub">
                    {engine && <><Link href={link(selected.brand_id)}>전체 엔진 보기</Link>{" · "}</>}
                    <Link href="/competition">닫기</Link>
                  </div>
                </div>
                <div className="sub" style={{ marginBottom: 8 }}>
                  {rows.length}개 프롬프트 · 언급률이 높은 순 · 자사 동반 = 같은 답변에 {ownName ?? "자사"}도 언급된 수
                </div>
                {rows.length === 0 ? (
                  <div className="muted">언급된 프롬프트가 없습니다.</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>프롬프트</th><th>상품</th>
                        <th className="num">언급 / 답변</th><th className="num">1순위</th><th className="num">평균 순위</th>
                        {!selected.is_own && <th className="num">자사 동반</th>}
                        {!engine && <th>언급 엔진</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <Link href={`/prompts/${r.id}?run=${run.id}&engine=${encodeURIComponent(engine ?? r.top_engine)}`}>{r.text}</Link>
                          </td>
                          <td>{r.product_group}</td>
                          <td className="num">{r.mentioned} / {r.answers}</td>
                          <td className="num">{r.first}</td>
                          <td className="num">{num(r.avg_pos)}위</td>
                          {!selected.is_own && (
                            <td className="num">{r.with_own === 0 ? <span className="badge red">없음</span> : r.with_own}</td>
                          )}
                          {!engine && <td className="sub">{(r.engines ?? []).join(", ")}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
