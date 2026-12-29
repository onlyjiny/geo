import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { HBars, Legend, Split, TableView, Tile, tint } from "@/components/Charts";
import { LineChart } from "@/components/LineChart";
import { Bar } from "@/components/Trend";
import { AREA, OTHER } from "@/lib/chart";
import { brandPalette, competitionCells, movers, shares, shareTrend, total, type Share } from "@/lib/competition";
import { sql } from "@/lib/db";
import { num, pct } from "@/lib/format";
import { describe, filterOptions, filterQS, ids, parseFilters, PERIODS, runWindow, where } from "@/lib/metrics";
import { BRAND_INTENT, BRAND_SQL } from "@/lib/taxonomy";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const BASIS = [
  { value: "", label: "위치 가중", key: "sov", help: "먼저 언급될수록 큰 비중(1/순위)" },
  { value: "mention", label: "언급 기준", key: "sov_mention", help: "언급된 답변 수의 비중" },
  { value: "cited", label: "인용 기준", key: "sov_cited", help: "브랜드 도메인을 출처로 인용한 답변 수의 비중" },
] as const;

/** Signed change in percentage points, coloured. */
function Delta({ v, digits = 1, unit = "%p", scale = 100 }: { v: number | null; digits?: number; unit?: string; scale?: number }) {
  if (v === null || !Number.isFinite(v)) return <span className="muted">–</span>;
  const x = v * scale;
  if (Math.abs(x) < 0.5 * 10 ** -digits) return <span className="muted">변동 없음</span>;
  return <span className={x > 0 ? "up" : "down"}>{x > 0 ? "▲" : "▼"} {Math.abs(x).toFixed(digits)}{unit}</span>;
}

export default async function Competition({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const opts = await filterOptions();
  const win = await runWindow(f);
  const scope = describe(f, opts.engines);
  const engineLabel = (code: string) => opts.engines.find((e) => e.code === code)?.label ?? code;
  const basis = BASIS.find((b) => b.value === one(sp.basis)) ?? BASIS[0];
  const qs = (extra: Record<string, string> = {}) => filterQS(f, { basis: basis.value, ...extra });

  const head = (
    <>
      <div className="page-head">
        <div>
          <h1>경쟁 분석</h1>
          <div className="sub">
            {win.current.length ? win.label : "선택한 기간에 공식 수집 결과가 없습니다."}
            {scope && ` · ${scope}`} · ‘{BRAND_INTENT}’ 제외 · 브랜드나 히트맵 칸을 누르면 언급된 프롬프트를 봅니다
          </div>
        </div>
      </div>
      <FilterBar value={f} periods={PERIODS} engines={opts.engines} products={opts.products} />
    </>
  );
  if (!win.current.length) return head;

  const runIds = ids(win.current);
  const [cur, prev, trend, palette] = await Promise.all([
    competitionCells(runIds, f), competitionCells(ids(win.previous), f), shareTrend(ids(win.trend), f), brandPalette(),
  ]);
  const answers = total(cur.answers);
  if (answers === 0) return <>{head}<div className="card">선택한 조건에 맞는 응답이 없습니다.</div></>;

  const rows = shares(cur.cells, answers);
  const prevRows = shares(prev.cells, total(prev.answers));
  const hasPrev = total(prev.answers) > 0;
  const prevOf = (id: number) => prevRows.find((r) => r.brand_id === id);
  const val = (r: Share | undefined) => (r ? (r[basis.key] as number) : 0);
  const ranked = [...rows].sort((a, b) => val(b) - val(a) || b.sov - a.sov);
  const prevRanked = [...prevRows].sort((a, b) => val(b) - val(a) || b.sov - a.sov);
  const rankOf = (list: Share[], id: number) => list.findIndex((r) => r.brand_id === id) + 1 || null;
  const maxVal = Math.max(...ranked.map(val), 0.0001);
  const own = rows.find((r) => r.is_own);
  const ownPrev = own ? prevOf(own.brand_id) : undefined;
  const leader = ranked[0];
  const ownRank = own ? rankOf(ranked, own.brand_id) : null;
  const ownRankPrev = own && hasPrev ? rankOf(prevRanked, own.brand_id) : null;
  const color = (id: number) => palette.byId.get(id) ?? OTHER;
  const byId = [...rows].sort((a, b) => Number(b.is_own) - Number(a.is_own) || a.brand_id - b.brand_id); // fixed order for legends
  // Trend: us and the three strongest competitors; more lines would hide the story.
  const lines = [own, ...ranked.filter((r) => !r.is_own).slice(0, 3)].filter((r): r is Share => Boolean(r));
  const points = trend.filter((t) => t.of(0)[basis.key] !== null);
  const sentiment = rows.some((r) => r.sent_n > 0);
  const changes = hasPrev ? movers(cur, prev, engineLabel).slice(0, 6) : [];
  const prevLabel = f.period === "latest" ? (win.previous[0] ? `공식 수집 #${win.previous[0].id} 대비` : "") : `직전 ${f.period}일 대비`;

  // Product × brand heatmap (FR-CMP-02), on the chosen SOV basis.
  const products = [...new Set(cur.answers.map((a) => a.product))].sort();
  const heat = products.map((p) => {
    const list = shares(cur.cells.filter((c) => c.product === p), total(cur.answers.filter((a) => a.product === p)));
    const byId = new Map(list.map((r) => [r.brand_id, r]));
    const top = Math.max(0, ...list.map(val));
    return { product: p, n: total(cur.answers.filter((a) => a.product === p)), byId, top };
  });
  const heatMax = Math.max(0.0001, ...heat.map((h) => h.top));

  // Who appears first in each engine.
  const firsts = new Map<string, { brand_id: number; name: string; n: number }[]>();
  for (const c of cur.cells) {
    if (!c.first) continue;
    const list = firsts.get(c.engine_code) ?? [];
    const x = list.find((y) => y.brand_id === c.brand_id);
    if (x) x.n += c.first; else list.push({ brand_id: c.brand_id, name: c.name, n: c.first });
    firsts.set(c.engine_code, list);
  }
  const engineOrder = opts.engines.map((e) => e.code).filter((c) => firsts.has(c));

  // Prompts that mention the selected brand.
  const brandId = Number(one(sp.brand)) || null;
  const selected = brandId ? rows.find((b) => b.brand_id === brandId) : null;
  const link = (id: number, extra: Record<string, string> = {}) => `/competition${qs({ brand: String(id), ...extra })}#mentions`;
  const s = sql();
  const latestRun = win.current[0].id;
  const mentionRows = selected
    ? await s`
        select p.id, p.text, p.product_group, p.intent,
               count(*)::int as answers,
               count(*) filter (where m.pos is not null)::int as mentioned,
               count(*) filter (where m.pos = 1)::int as first,
               avg(m.pos)::float as avg_pos,
               count(*) filter (where m.pos is not null and a.own_mentioned)::int as with_own,
               array_agg(distinct e.label) filter (where m.pos is not null) as engines,
               (array_agg(r.engine_code order by m.pos nulls last, e.sort_order))[1] as top_engine,
               (array_agg(r.run_id order by r.run_id desc))[1] as last_run
        from responses r join analyses a on a.response_id = r.id
        join prompts p on p.id = r.prompt_id
        join engines e on e.code = r.engine_code
        left join lateral (
          select min((b->>'position')::int) as pos from jsonb_array_elements(a.brands) b
          where (b->>'brand_id')::int = ${selected.brand_id}
        ) m on true
        where r.run_id = any(${runIds}) and r.status = 'ok' and not ${s.unsafe(BRAND_SQL)} ${where(f)}
        group by p.id, p.text, p.product_group, p.intent
        having count(*) filter (where m.pos is not null) > 0
        order by count(*) filter (where m.pos is not null)::float / count(*) desc, avg(m.pos), p.id`
    : [];

  return (
    <>
      {head}
      <div className="stack">
        <div className="grid g4">
          <Tile color={AREA.competitive} label={`자사 SOV (${basis.label})`} value={pct(val(own), 1)} trend={own ? points.map((t) => t.of(own.brand_id)[basis.key]!) : []}
                delta={hasPrev ? <Delta v={val(own) - val(ownPrev)} /> : "비교할 이전 수집 없음"} />
          <div className="card kpi tinted" style={tint("var(--c1)")}>
            <div className="label">자사 순위</div>
            <div className="value">{ownRank ? `${ownRank}위` : "–"}<span className="muted" style={{ fontSize: 14, fontWeight: 400 }}> / {ranked.length}개 브랜드</span></div>
            <div className="delta">
              {ownRank && ownRankPrev ? (ownRank === ownRankPrev ? "변동 없음" : <Delta v={ownRankPrev - ownRank} digits={0} unit="계단" scale={1} />) : "–"}
            </div>
          </div>
          <div className="card kpi tinted" style={tint("var(--c2)")}>
            <div className="label">1위와의 격차</div>
            <div className="value">{own && leader && leader.brand_id !== own.brand_id ? `${((val(leader) - val(own)) * 100).toFixed(1)}%p` : own ? "자사 1위" : "–"}</div>
            <div className="delta">1위 {leader?.name} {pct(val(leader), 1)}</div>
          </div>
          <div className="card kpi tinted" style={tint("var(--c3)")}>
            <div className="label">자사 먼저 언급 비율</div>
            <div className="value">{pct(own?.first_rate)}</div>
            <div className="delta">
              {hasPrev && own && ownPrev ? <><Delta v={own.first_rate - ownPrev.first_rate} /> · </> : null}언급된 답변 중 첫 번째로 나온 비율
            </div>
          </div>
        </div>

        <div className="grid g21">
          <div className="card">
            <div className="page-head" style={{ marginBottom: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>Share of Voice 리더보드</h2>
                <div className="sub">{basis.help} · 응답 {answers.toLocaleString()}건{prevLabel && ` · 변화는 ${prevLabel}`}</div>
              </div>
              <div className="seg">
                {BASIS.map((b) => (
                  <Link key={b.value} href={`/competition${filterQS(f, { basis: b.value })}`} className={b.value === basis.value ? "on" : ""}>{b.label}</Link>
                ))}
              </div>
            </div>
            <HBars max={maxVal} labelWidth={140} textWidth={130} rows={ranked.map((b, i) => {
              const p = prevOf(b.brand_id);
              return {
                key: b.brand_id, value: val(b), prev: p ? val(p) : null, color: color(b.brand_id),
                label: <>{i + 1}. <Link href={link(b.brand_id)}>{b.is_own ? <b>{b.name}</b> : b.name}</Link></>,
                text: <><b>{pct(val(b), 1)}</b> {hasPrev ? (p ? <Delta v={val(b) - val(p)} /> : <span className="badge amber">신규</span>) : null}</>,
                tip: `언급률 ${pct(b.mention_rate)} · 평균 ${num(b.avg_position)}위\n인용 ${b.cited}건${b.positive === null ? "" : ` · 긍정 ${pct(b.positive)}`}`,
              };
            })} />
            {hasPrev && <div className="sub" style={{ marginTop: 8 }}>검은 선 = 직전 수집의 값</div>}
            <TableView label="순위·언급률·인용·긍정 표로 보기">
            <table className="lb">
              <thead>
                <tr>
                  <th className="num">순위</th><th>브랜드</th><th>SOV</th><th className="num"></th><th className="num">변화</th>
                  <th className="num">언급률</th><th className="num">평균 순위</th><th className="num" title="출처에 브랜드 도메인이 들어간 답변 수">인용</th>
                  <th className="num" title="LLM 분석기가 판정한 브랜드별 감성 중 긍정 비율">긍정</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((b, i) => {
                  const p = prevOf(b.brand_id);
                  const pr = hasPrev ? rankOf(prevRanked, b.brand_id) : null;
                  return (
                    <tr key={b.brand_id}>
                      <td className="num">
                        {i + 1}
                        {pr && pr !== i + 1 && <span className={pr > i + 1 ? "up" : "down"} style={{ fontSize: 11, marginLeft: 4 }}>{pr > i + 1 ? "▲" : "▼"}{Math.abs(pr - i - 1)}</span>}
                      </td>
                      <td className="nowrap"><Link href={link(b.brand_id)}>{b.is_own ? <b>{b.name} (자사)</b> : b.name}</Link></td>
                      <td style={{ width: "28%" }}><Bar value={val(b) / maxVal} own={b.is_own} /></td>
                      <td className="num">{pct(val(b), 1)}</td>
                      <td className="num nowrap">{hasPrev ? (p ? <Delta v={val(b) - val(p)} /> : <span className="badge amber">신규</span>) : "–"}</td>
                      <td className="num">{pct(b.mention_rate)}</td>
                      <td className="num">{num(b.avg_position)}위</td>
                      <td className="num">{b.cited}</td>
                      <td className="num">{b.positive === null ? <span className="muted">–</span> : <span title={`부정 ${pct(b.negative)} · ${b.sent_n}건`}>{pct(b.positive)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </TableView>
            <div className="sub" style={{ marginTop: 8 }}>
              인용 = 출처에 그 브랜드의 도메인(설정 › 경쟁사)이 들어간 답변 수.
              {!sentiment && " 긍정 = 브랜드 묘사가 긍정적인 답변 비율로, LLM 분석 모드로 수집한 응답부터 채워집니다(규칙 분석은 감성을 판정하지 않음)."}
            </div>
          </div>

          <div className="card">
            <h2>주요 변화</h2>
            <div className="sub" style={{ marginBottom: 8 }}>{prevLabel || "이전 기간 없음"}</div>
            {!hasPrev ? (
              <div className="muted">비교할 이전 공식 수집이 없습니다.</div>
            ) : changes.length === 0 ? (
              <div className="muted">눈에 띄는 변화가 없습니다 (상품별 SOV ±3%p, 평균 순위 ±0.5, 엔진별 인용 ±5%p 기준).</div>
            ) : (
              <ul className="movers">
                {changes.map((m, i) => (
                  <li key={i}>
                    <span className={`badge ${m.tone === "up" ? "green" : m.tone === "down" ? "red" : m.tone === "new" ? "amber" : "blue"}`}>
                      {m.tone === "up" ? "상승" : m.tone === "down" ? "하락" : m.tone === "new" ? "신규" : "변화"}
                    </span>
                    <span>{m.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="grid g2">
          <div className="card">
            <h2>SOV 추이</h2>
            <div className="sub" style={{ marginBottom: 8 }}>{basis.label} · 자사와 상위 경쟁사 3곳 · 최근 공식 수집 {points.length}회</div>
            <Legend items={lines.map((r) => ({ name: r.name, color: color(r.brand_id), line: true }))} />
            <LineChart title={`${basis.label} SOV 추이`} fmt="pct" height={240} labels={points.map((t) => `#${t.run}`)} notes={points.map((t) => `공식 수집 #${t.run}`)}
                       series={lines.map((r) => ({ name: r.name, color: color(r.brand_id), strong: r.is_own, values: points.map((t) => t.of(r.brand_id)[basis.key]) }))} />
          </div>
          <div className="card">
            <h2>엔진별 가장 먼저 언급되는 브랜드</h2>
            <div className="sub" style={{ marginBottom: 8 }}>답변에서 첫 번째로 나온 브랜드의 비중 · 칸을 누르면 그 프롬프트를 봅니다</div>
            <Legend items={byId.map((r) => ({ name: r.name, color: color(r.brand_id) }))} />
            <div className="hbars" style={{ marginTop: 12 }}>
              {engineOrder.map((code) => (
                <div key={code} className="hbar" style={{ gridTemplateColumns: "130px minmax(0, 1fr)" }}>
                  <div className="hbar-label">{engineLabel(code)}</div>
                  <Split parts={byId.map((b) => ({ b, n: firsts.get(code)!.find((x) => x.brand_id === b.brand_id)?.n ?? 0 })).map(({ b, n }) => ({
                    key: b.brand_id, name: b.name, value: n, color: color(b.brand_id), on: b.brand_id === brandId && code === f.engine,
                    href: `/competition${filterQS({ ...f, engine: code, channel: "" }, { basis: basis.value, brand: String(b.brand_id) })}#mentions`,
                  }))} />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <h2>상품별 Share of Voice</h2>
          <div className="sub" style={{ marginBottom: 8 }}>상품 × 브랜드 · {basis.label} · 열마다 브랜드 색, 진할수록 높음(가장 높은 칸 기준) · 테두리는 그 상품의 1위</div>
          <div style={{ overflowX: "auto" }}>
            <table className="heatmap">
              <thead>
                <tr>
                  <th>상품</th><th className="num">응답</th>
                  {ranked.map((b) => <th key={b.brand_id} className="num nowrap">{b.is_own ? <b>{b.name}</b> : b.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {heat.map((h) => (
                  <tr key={h.product}>
                    <td className="nowrap">{h.product}</td>
                    <td className="num muted">{h.n}</td>
                    {ranked.map((b) => {
                      const v = val(h.byId.get(b.brand_id));
                      const lead = v > 0 && v === h.top;
                      return (
                        <td key={b.brand_id} className="num" style={{ padding: 2 }}>
                          <Link
                            href={link(b.brand_id, { product: h.product })}
                            className={`hm${lead ? " lead" : ""}`}
                            style={{ background: `color-mix(in srgb, ${color(b.brand_id)} ${((v / heatMax) ** 1.5 * 70).toFixed(0)}%, #fff)` }}
                            title={`${h.product} · ${b.name}: ${pct(v, 1)} — 언급된 프롬프트 보기`}
                          >
                            {v ? pct(v) : "·"}
                          </Link>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {brandId && (
          <div className="card" id="mentions">
            {!selected ? (
              <div>선택한 조건에서 해당 브랜드가 언급되지 않았습니다.</div>
            ) : (
              <>
                <div className="page-head" style={{ marginBottom: 8 }}>
                  <h2 style={{ margin: 0 }}>
                    {selected.name}{selected.is_own ? " (자사)" : ""} 언급 프롬프트{scope && ` · ${scope}`}
                  </h2>
                  <div className="sub"><Link href={`/competition${qs()}`}>닫기</Link></div>
                </div>
                <div className="sub" style={{ marginBottom: 8 }}>
                  {mentionRows.length}개 프롬프트 · 언급률이 높은 순 · 자사 동반 = 같은 답변에 {own?.name ?? "자사"}도 언급된 수
                </div>
                {mentionRows.length === 0 ? (
                  <div className="muted">언급된 프롬프트가 없습니다.</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>프롬프트</th><th>상품</th>
                        <th className="num">언급 / 답변</th><th className="num">1순위</th><th className="num">평균 순위</th>
                        {!selected.is_own && <th className="num">자사 동반</th>}
                        {!f.engine && <th>언급 엔진</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {mentionRows.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <Link href={`/prompts/${r.id}?run=${r.last_run ?? latestRun}&engine=${encodeURIComponent(f.engine || r.top_engine)}`}>{r.text}</Link>
                          </td>
                          <td className="nowrap">{r.product_group}</td>
                          <td className="num">{r.mentioned} / {r.answers}</td>
                          <td className="num">{r.first}</td>
                          <td className="num">{num(r.avg_pos)}위</td>
                          {!selected.is_own && (
                            <td className="num">{r.with_own === 0 ? <span className="badge red">없음</span> : r.with_own}</td>
                          )}
                          {!f.engine && <td className="sub">{(r.engines ?? []).join(", ")}</td>}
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
