import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { Bar } from "@/components/Trend";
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
          <div className="grid g3">
            <div className="card kpi">
              <div className="label">GEO 점수</div>
              <div className="row" style={{ alignItems: "baseline" }}>
                <div className="score-big">{num(m.geo_score, 0)}</div>
                <div style={{ fontSize: 28, fontWeight: 700 }}>{grade(m.geo_score)}</div>
              </div>
              <div className="delta">
                {prev ? <>직전 기간 {num(prev.geo_score, 1)} → <Change d={m.geo_score - prev.geo_score} /></> : "직전 기간 데이터 없음"}
              </div>
            </div>
            <div className="card kpi">
              <div className="label">신뢰도</div>
              <div className="value">{conf.low ? <span className="badge amber" style={{ fontSize: 16 }}>낮음</span> : <span className="badge green" style={{ fontSize: 16 }}>보통 이상</span>}</div>
              <div className="delta">
                {conf.low ? conf.reasons.join(" · ") : `응답 ${m.n.toLocaleString()}건 · 실패율 ${pct(m.failRate, 1)}`}
              </div>
              <div className="sub" style={{ marginTop: 6 }}>응답 30건 미만이거나 수집 실패가 20%를 넘으면 낮음으로 표시합니다.</div>
            </div>
            <div className="card kpi">
              <div className="label">등급 기준</div>
              <div className="sub" style={{ marginTop: 6, lineHeight: 1.8 }}>
                A 80 이상 · B 65 이상 · C 50 이상 · D 35 이상 · F 35 미만
              </div>
              <div className="sub">목표값 설정(FR-SCR-07)은 다음 단계에서 추가합니다.</div>
            </div>
          </div>

          <div className="card">
            <h2>영역별 분해</h2>
            <div className="sub" style={{ marginBottom: 8 }}>
              가시성·인용·경쟁력은 자사 이름이 들어간 &lsquo;{BRAND_INTENT}&rsquo;를 빼고 계산합니다(응답 {m.n.toLocaleString()}건).
              인식은 그 질문까지 포함한 전체 응답으로 계산합니다{m.brand ? `(${(m.n + m.brand.n).toLocaleString()}건)` : ""}.
            </div>
            <table>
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
            </table>
          </div>

          {m.brand && (
            <div className="card">
              <h2>{BRAND_INTENT} 지표</h2>
              <div className="sub" style={{ marginBottom: 8 }}>
                자사 이름을 넣어 물으면 답변에 자사가 나오는 것이 당연하므로 노출·경쟁 점수에서는 뺍니다.
                대신 그 답변이 자사를 정확하고 우호적으로 설명하는지, 공식 사이트를 출처로 쓰는지를 따로 봅니다.
              </div>
              <table>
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
              </table>
            </div>
          )}

          <div className="grid g2">
            <div className="card">
              <h2>입력 지표</h2>
              <table>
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
              </table>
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
                <table>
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
                </table>
              )}
            </div>
          </div>

          <div className="card">
            <h2>엔진·상품별 점수</h2>
            <table>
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
            </table>
          </div>
        </div>
      )}
    </>
  );
}
