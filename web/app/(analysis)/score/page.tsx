import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { Diverging, Dumbbells, Earned, Gauge, HBars, Legend, TableView, Tile } from "@/components/Charts";
import { Bar } from "@/components/Trend";
import { AREA, gradeColor, GRADES } from "@/lib/chart";
import { grade, num, pct } from "@/lib/format";
import {
  type Agg, aggregates, confidence, describe, filterOptions, ids, type Metrics, type Part, parseFilters,
  PERIODS, pick, READINESS_WEIGHT, runWindow, score, scoreBy, WEIGHTS,
} from "@/lib/metrics";
import { BRAND_INTENT } from "@/lib/taxonomy";

type SP = Promise<Record<string, string | string[] | undefined>>;
const TOTAL = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);

const PARTS: { key: Part; label: string; formula: string; inputs: (m: Metrics) => string }[] = [
  {
    key: "visibility", label: "가시성",
    formula: "100 × (0.8 × 언급률 + 0.2 × 엔진 커버리지)",
    inputs: (m) => `언급률(중요도 가중) ${pct(m.mention_rate, 1)} · 엔진 커버리지 ${pct(m.engine_coverage)} (${m.engines_with}/${m.engines_total}개 엔진)`,
  },
  {
    key: "citation", label: "인용",
    formula: "100 × 자사 도메인 인용률",
    inputs: (m) => `자사 도메인 인용률 ${pct(m.citation_rate, 1)}`,
  },
  {
    key: "competitive", label: "경쟁력",
    formula: "100 × (0.6 × SOV + 0.4 × 순위 점수), 순위 점수 = max(0, 1 − (평균 순위 − 1) ÷ 5)",
    inputs: (m) => `SOV(위치 가중) ${pct(m.sov, 1)} · 평균 순위 ${num(m.avg_position)}위 → 순위 점수 ${num(m.rank_score, 2)}`,
  },
  {
    key: "perception", label: "인식",
    formula: "100 × (0.7 × (감성 + 1) ÷ 2 + 0.3 × (1 − 위험 지수))",
    inputs: (m) => `감성 ${num(m.sentiment, 2)} (−1~1) · 위험 지수 ${num(Math.min(1, m.risk_rate), 3)} (위험 2점·주의 1점 ÷ 응답 수, 최대 1)`,
  },
];

const INDICATORS: { label: string; get: (m: Metrics) => number | null; fmt: (v: number) => string; unit: string; invert?: boolean }[] = [
  { label: "언급률 (중요도 가중)", get: (m) => m.mention_rate * 100, fmt: (v) => `${v.toFixed(1)}%`, unit: "%p" },
  { label: "엔진 커버리지", get: (m) => m.engine_coverage * 100, fmt: (v) => `${v.toFixed(0)}%`, unit: "%p" },
  { label: "자사 도메인 인용률", get: (m) => m.citation_rate * 100, fmt: (v) => `${v.toFixed(1)}%`, unit: "%p" },
  { label: "SOV (위치 가중)", get: (m) => m.sov * 100, fmt: (v) => `${v.toFixed(1)}%`, unit: "%p" },
  { label: "평균 언급 순위", get: (m) => m.avg_position, fmt: (v) => `${v.toFixed(1)}위`, unit: "위", invert: true },
  { label: "감성 (−1~1)", get: (m) => m.sentiment, fmt: (v) => v.toFixed(2), unit: "" },
  { label: "위험 지수", get: (m) => m.risk_rate, fmt: (v) => v.toFixed(3), unit: "", invert: true },
  { label: "응답 수 (브랜드 질문 제외)", get: (m) => m.n, fmt: (v) => v.toLocaleString(), unit: "건" },
];

function Change({ d, digits = 1, unit = "", invert = false }: { d: number | null; digits?: number; unit?: string; invert?: boolean }) {
  if (d === null) return <span className="sub">–</span>;
  if (Math.abs(d) < 10 ** -digits / 2) return <span className="sub">{(0).toFixed(digits)}{unit}</span>;
  const good = invert ? d < 0 : d > 0;
  return <span className={good ? "up" : "down"}>{d > 0 ? "+" : ""}{d.toFixed(digits)}{unit}</span>;
}

/** FR-SCR-05: estimated effect of each engine / product on the GEO Score change. */
function factors(cur: Agg[], prev: Agg[], key: "engine_code" | "product", total: number, label: (k: string) => string) {
  const now = scoreBy(cur, key), before = scoreBy(prev, key);
  const share = new Map<string, number>();
  for (const c of cur) share.set(c[key], (share.get(c[key]) ?? 0) + c.n);
  return [...now]
    .filter(([, m]) => m)
    .map(([k, m]) => {
      const b = before.get(k) ?? null;
      const w = (share.get(k) ?? 0) / total;
      const delta = b ? m!.geo_score - b.geo_score : null;
      return { dim: key === "engine_code" ? "엔진" : "상품", name: label(k), now: m!.geo_score, before: b?.geo_score ?? null, delta, share: w, impact: delta === null ? null : delta * w };
    });
}

export default async function ScorePage({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const opts = await filterOptions();
  const win = await runWindow(f);
  const cells = await aggregates([...ids(win.current), ...ids(win.previous)], f);
  const cur = pick(cells, ids(win.current)), prevCells = pick(cells, ids(win.previous));
  const m = score(cur), prev = score(prevCells);
  const denom = TOTAL + (m?.readiness != null ? READINESS_WEIGHT : 0);
  const mixed = new Set(cur.map((c) => c.readiness === null)).size > 1;
  const conf = confidence(m);
  const scope = describe(f, opts.engines);
  const engineLabel = (c: string) => opts.engines.find((e) => e.code === c)?.label ?? c;
  const order = new Map(opts.engines.map((e, i) => [e.label, i]));
  const rows = m
    ? [
        ...factors(cur, prevCells, "engine_code", m.n, engineLabel).sort((a, b) => (order.get(a.name) ?? 99) - (order.get(b.name) ?? 99)),
        ...factors(cur, prevCells, "product", m.n, (p) => p).sort((a, b) => b.share - a.share || a.name.localeCompare(b.name)),
      ]
    : [];
  const top = rows.filter((r) => r.impact !== null).sort((a, b) => Math.abs(b.impact!) - Math.abs(a.impact!)).slice(0, 5);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>GEO 점수</h1>
          <div className="sub">
            {win.current.length ? win.label : "선택한 기간에 공식 수집 결과가 없습니다."}
            {win.previous.length > 0 && ` · 비교: 직전 기간 공식 수집 ${win.previous.length}회`}
            {scope && ` · ${scope}`}
          </div>
        </div>
      </div>
      <FilterBar value={f} periods={PERIODS} engines={opts.engines} products={opts.products} />

      {!m ? (
        <div className="card">선택한 조건에 맞는 응답이 없습니다.</div>
      ) : (
        <div className="stack">
          <div className="grid score-top">
            <div className="card">
              <h2 style={{ margin: 0 }}>GEO 점수</h2>
              <Gauge value={m.geo_score} label="GEO 점수">
                <div className="sub">
                  {prev ? <>직전 기간 {num(prev.geo_score, 1)} → <Change d={m.geo_score - prev.geo_score} /></> : "직전 기간 데이터 없음"}
                </div>
                <div className="sub">A 80 · B 65 · C 50 · D 35 이상 · F 35 미만</div>
              </Gauge>
            </div>
            <div className="card">
              <h2>영역별 변화</h2>
              <Dumbbells labelWidth={86} rows={[
                ...PARTS.map((p) => ({ key: p.key as string, label: p.label, now: m[p.key], before: prev ? prev[p.key] : null, color: AREA[p.key] as string })),
                ...(m.readiness !== null ? [{ key: "readiness", label: "AI 준비도", now: m.readiness, before: prev?.readiness ?? null, color: AREA.readiness }] : []),
              ].map((r) => ({ ...r, text: <><b>{num(r.now, 0)}</b> <Change d={r.before === null ? null : r.now - r.before} /></> }))} />
              {prev && <div className="sub" style={{ marginTop: 6 }}>흰 점 = 직전 기간 · 색 점 = 현재</div>}
            </div>
            <div className="card kpi">
              <div className="label">신뢰도</div>
              <div className="value">{conf.low ? <span className="badge amber" style={{ fontSize: 16 }}>낮음</span> : <span className="badge green" style={{ fontSize: 16 }}>보통 이상</span>}</div>
              <div className="delta">
                {conf.low ? conf.reasons.join(" · ") : `응답 ${m.n.toLocaleString()}건 · 실패율 ${pct(m.failRate, 1)}`}
              </div>
              <div className="sub" style={{ marginTop: 6 }}>응답 30건 미만이거나 수집 실패가 20%를 넘으면 낮음으로 표시합니다.</div>
            </div>
          </div>

          <div className="card">
            <h2>영역별 분해</h2>
            <div className="sub" style={{ marginBottom: 8 }}>
              가시성·인용·경쟁력은 자사 이름이 들어간 &lsquo;{BRAND_INTENT}&rsquo;를 빼고 계산합니다(응답 {m.n.toLocaleString()}건).
              인식은 그 질문까지 포함한 전체 응답으로 계산합니다{m.brand ? `(${(m.n + m.brand.n).toLocaleString()}건)` : ""}.
            </div>
            <Earned parts={[
              ...PARTS.map((p) => ({ label: p.label, weight: WEIGHTS[p.key], score: m[p.key], color: AREA[p.key] as string })),
              ...(m.readiness !== null ? [{ label: "AI 준비도", weight: READINESS_WEIGHT, score: m.readiness, color: AREA.readiness }] : []),
            ]} />
            <div className="sub" style={{ marginTop: 8 }}>칸 너비는 배점(100점 환산), 진한 부분은 얻은 점수입니다.</div>
            <TableView label="산식과 정확한 수치 보기"><table>
              <thead>
                <tr>
                  <th>영역</th><th className="num">가중치</th><th style={{ width: "18%" }}>점수</th><th className="num">점수</th>
                  <th className="num">기여</th><th className="num">직전</th><th className="num">변화</th><th>산식 · 입력값</th>
                </tr>
              </thead>
              <tbody>
                {PARTS.map((p) => (
                  <tr key={p.key}>
                    <td><b>{p.label}</b></td>
                    <td className="num">{WEIGHTS[p.key]}</td>
                    <td><Bar value={m[p.key] / 100} /></td>
                    <td className="num">{num(m[p.key], 1)}</td>
                    <td className="num">{num((m[p.key] * WEIGHTS[p.key]) / denom, 1)}</td>
                    <td className="num">{prev ? num(prev[p.key], 1) : "–"}</td>
                    <td className="num"><Change d={prev ? m[p.key] - prev[p.key] : null} /></td>
                    <td>
                      <div style={{ fontSize: 13 }}>{p.formula}</div>
                      <div className="sub">{p.inputs(m)}</div>
                    </td>
                  </tr>
                ))}
                {m.readiness !== null ? (
                  <tr>
                    <td><b>AI 준비도</b></td>
                    <td className="num">{READINESS_WEIGHT}</td>
                    <td><Bar value={m.readiness / 100} /></td>
                    <td className="num">{num(m.readiness, 1)}</td>
                    <td className="num">{num((m.readiness * READINESS_WEIGHT) / denom, 1)}</td>
                    <td className="num">{prev?.readiness != null ? num(prev.readiness, 1) : "–"}</td>
                    <td className="num"><Change d={prev?.readiness != null ? m.readiness - prev.readiness : null} /></td>
                    <td>
                      <div style={{ fontSize: 13 }}>(0.30 × 기술 접근성 + 0.15 × 구조화 데이터) ÷ 0.45</div>
                      <div className="sub">
                        수집 당시 최신 <Link href="/audit">사이트 진단</Link> 결과를 씁니다. 엔진·채널·상품 필터와 무관합니다.
                        콘텐츠 적합성(25%)·신뢰 신호(30%)는 아직 진단하지 않습니다.
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr>
                    <td><b>AI 준비도</b></td>
                    <td className="num">{READINESS_WEIGHT}</td>
                    <td colSpan={6} className="sub">
                      {m.readiness === null && mixed
                        ? "기간 안에 사이트 진단 전후 수집이 섞여 있어 이 기간은 준비도를 빼고 80점을 100점 만점으로 환산했습니다."
                        : <>이 수집 때는 사이트 진단 결과가 없어 나머지 80점을 100점 만점으로 환산했습니다. <Link href="/audit">사이트 진단</Link>을 실행하면 다음 수집부터 반영됩니다.</>}
                    </td>
                  </tr>
                )}
                <tr>
                  <td><b>GEO Score</b></td>
                  <td className="num">{denom}</td>
                  <td><Bar value={m.geo_score / 100} /></td>
                  <td className="num"><b>{num(m.geo_score, 1)}</b></td>
                  <td className="num"><b>{num(m.geo_score, 1)}</b></td>
                  <td className="num">{prev ? num(prev.geo_score, 1) : "–"}</td>
                  <td className="num"><Change d={prev ? m.geo_score - prev.geo_score : null} /></td>
                  <td className="sub">Σ(영역 점수 × 가중치) ÷ {denom} · 기여 = 영역 점수 × 가중치 ÷ {denom}</td>
                </tr>
              </tbody>
            </table></TableView>
          </div>

          {m.brand && (
            <div className="card">
              <h2>{BRAND_INTENT} 지표</h2>
              <div className="sub" style={{ marginBottom: 8 }}>
                자사 이름을 넣어 물으면 답변에 자사가 나오는 것이 당연하므로 노출·경쟁 점수에서는 뺍니다.
                대신 그 답변이 자사를 정확하고 우호적으로 설명하는지, 공식 사이트를 출처로 쓰는지를 따로 봅니다.
              </div>
              <div className="grid g4">
                <Tile color={AREA.visibility} label="자사 언급률" value={pct(m.brand.mention_rate)} ratio={m.brand.mention_rate}
                      delta={<Change d={prev?.brand ? (m.brand.mention_rate - prev.brand.mention_rate) * 100 : null} unit="%p" />} />
                <Tile color={AREA.citation} label="자사 도메인 인용률" value={pct(m.brand.citation_rate)} ratio={m.brand.citation_rate}
                      delta={<Change d={prev?.brand ? (m.brand.citation_rate - prev.brand.citation_rate) * 100 : null} unit="%p" />} />
                <Tile color={AREA.perception} label="평균 감성 (−1~1)" value={num(m.brand.sentiment, 2)} ratio={m.brand.sentiment === null ? null : (m.brand.sentiment + 1) / 2}
                      delta={<Change d={m.brand.sentiment !== null && prev?.brand?.sentiment != null ? m.brand.sentiment - prev.brand.sentiment : null} digits={2} />} />
                <Tile color="var(--c2)" label="위험 표현 지수" value={num(m.brand.risk_rate, 3)} ratio={m.brand.risk_rate}
                      delta={<><Change d={prev?.brand ? m.brand.risk_rate - prev.brand.risk_rate : null} digits={3} invert /> · 낮을수록 좋음</>} />
              </div>
              <TableView><table>
                <thead><tr><th>지표</th><th className="num">현재</th><th className="num">직전</th><th className="num">변화</th><th>의미</th></tr></thead>
                <tbody>
                  {([
                    ["응답 수", m.brand.n, prev?.brand?.n ?? null, (v: number) => `${v.toLocaleString()}건`, 0, "", false, "질문 수 × 엔진 × 샘플"],
                    ["자사 언급률", m.brand.mention_rate, prev?.brand?.mention_rate ?? null, (v: number) => pct(v, 1), 1, "%p", false, "100%가 아니면 엔진이 자사를 인식하지 못한 답변이 있음"],
                    ["자사 도메인 인용률", m.brand.citation_rate, prev?.brand?.citation_rate ?? null, (v: number) => pct(v, 1), 1, "%p", false, "자사에 대해 물었을 때 공식 사이트를 출처로 쓰는 비율"],
                    ["평균 감성 (−1~1)", m.brand.sentiment, prev?.brand?.sentiment ?? null, (v: number) => num(v, 2), 2, "", false, "인식 점수에 포함"],
                    ["위험 표현 지수", m.brand.risk_rate, prev?.brand?.risk_rate ?? null, (v: number) => num(v, 3), 3, "", true, "위험 2·주의 1 가중 평균, 인식 점수에 포함"],
                  ] as const).map(([label, a, b, fmt, digits, unit, invert, help]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td className="num">{a === null ? "–" : fmt(a)}</td>
                      <td className="num">{b === null ? "–" : fmt(b)}</td>
                      <td className="num">
                        <Change d={a !== null && b !== null ? (unit === "%p" ? (a - b) * 100 : a - b) : null} digits={digits} unit={unit} invert={invert} />
                      </td>
                      <td className="sub">{help}</td>
                    </tr>
                  ))}
                </tbody>
              </table></TableView>
            </div>
          )}

          <div className="grid g2">
            <div className="card">
              <h2>입력 지표</h2>
              <HBars max={1} labelWidth={150} textWidth={104} rows={([
                ["언급률 (중요도 가중)", m.mention_rate, prev?.mention_rate, AREA.visibility], ["엔진 커버리지", m.engine_coverage, prev?.engine_coverage, AREA.visibility],
                ["자사 도메인 인용률", m.citation_rate, prev?.citation_rate, AREA.citation], ["SOV (위치 가중)", m.sov, prev?.sov, AREA.competitive],
              ] as const).map(([label, v, b, color]) => ({
                key: label, color, label, value: v, prev: b ?? null, text: <><b>{pct(v, 1)}</b> <Change d={b == null ? null : (v - b) * 100} unit="%p" /></>,
                tip: b == null ? pct(v, 1) : `직전 ${pct(b, 1)} → 현재 ${pct(v, 1)}`,
              }))} />
              <div className="sub" style={{ marginTop: 10 }}>
                {prev && "검은 선 = 직전 기간 · "}평균 {num(m.avg_position)}위 · 감성 {num(m.sentiment, 2)} · 위험 지수 {num(m.risk_rate, 3)} · 응답 {m.n.toLocaleString()}건
              </div>
              <TableView><table>
                <thead><tr><th>지표</th><th className="num">현재</th><th className="num">직전</th><th className="num">변화</th></tr></thead>
                <tbody>
                  {INDICATORS.map((i) => {
                    const a = i.get(m), b = prev ? i.get(prev) : null;
                    return (
                      <tr key={i.label}>
                        <td>{i.label}</td>
                        <td className="num">{a === null ? "–" : i.fmt(a)}</td>
                        <td className="num">{b === null ? "–" : i.fmt(b)}</td>
                        <td className="num">
                          <Change d={a !== null && b !== null ? a - b : null} digits={i.label.startsWith("위험") ? 3 : i.label.startsWith("감성") ? 2 : i.unit === "건" ? 0 : 1} unit={i.unit} invert={i.invert} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></TableView>
            </div>
            <div className="card">
              <h2>변동 원인 Top 5</h2>
              <div className="sub" style={{ marginBottom: 8 }}>
                엔진·상품별 점수 변화 × 응답 비중으로 추정한 영향입니다. 합계가 전체 변화와 정확히 같지는 않습니다.
              </div>
              {!prev ? (
                <p className="muted">비교할 직전 기간 데이터가 없습니다. 기간을 넓히거나 다음 공식 수집 후 확인하세요.</p>
              ) : top.length === 0 ? (
                <p className="muted">비교 가능한 엔진·상품이 없습니다.</p>
              ) : (
                <>
                  <Diverging labelWidth={170} rows={top.map((r) => ({
                    key: `${r.dim}${r.name}`, label: <><span className="badge">{r.dim}</span> {r.name}</>, value: r.impact!, text: <Change d={r.impact} />,
                    tip: `점수 ${num(r.before, 1)} → ${num(r.now, 1)}\n응답 비중 ${pct(r.share)}`,
                  }))} />
                  <TableView><table>
                  <thead><tr><th>구분</th><th>대상</th><th className="num">점수 변화</th><th className="num">비중</th><th className="num">영향(추정)</th></tr></thead>
                  <tbody>
                    {top.map((r) => (
                      <tr key={`${r.dim}${r.name}`}>
                        <td><span className="badge">{r.dim}</span></td>
                        <td>{r.name}</td>
                        <td className="num">{num(r.before, 1)} → {num(r.now, 1)}</td>
                        <td className="num">{pct(r.share)}</td>
                        <td className="num"><Change d={r.impact} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table></TableView>
                </>
              )}
            </div>
          </div>

          <div className="card">
            <h2>엔진·상품별 점수</h2>
            <Legend items={[...GRADES].reverse().map((g, i, all) => ({ name: `${g.name} 등급 ${i ? `${g.from}–${all[i - 1].from - 1}` : `${g.from} 이상`}`, color: g.color }))} />
            {prev && <div className="sub">색 점 = 현재(등급 색) · 흰 점 = 직전 기간</div>}
            <div className="grid g2" style={{ marginTop: 10 }}>
              {(["엔진", "상품"] as const).map((dim) => (
                <div key={dim}>
                  <div className="section-label">{dim}별</div>
                  <Dumbbells labelWidth={140} rows={rows.filter((r) => r.dim === dim).sort((a, b) => b.now - a.now).map((r) => ({
                    key: r.name, label: r.name, now: r.now, before: r.before, color: gradeColor(r.now), text: <><b>{num(r.now, 0)}</b> <Change d={r.delta} /></>,
                  }))} />
                </div>
              ))}
            </div>
            <TableView><table>
              <thead><tr><th>구분</th><th>대상</th><th className="num">현재</th><th className="num">직전</th><th className="num">변화</th><th className="num">응답 비중</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.dim}${r.name}`}>
                    <td><span className="badge">{r.dim}</span></td>
                    <td>{r.name}</td>
                    <td className="num">{num(r.now, 1)}</td>
                    <td className="num">{num(r.before, 1)}</td>
                    <td className="num"><Change d={r.delta} /></td>
                    <td className="num">{pct(r.share)}</td>
                  </tr>
                ))}
              </tbody>
            </table></TableView>
          </div>
        </div>
      )}
    </>
  );
}
