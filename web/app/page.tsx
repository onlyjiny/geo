import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { RunPanel } from "@/components/RunPanel";
import { allowed } from "@/lib/auth";
import { CellBar, Earned, Gauge, HBars, Tile } from "@/components/Charts";
import { AREA, gradeColor } from "@/lib/chart";
import { brandPalette } from "@/lib/competition";
import { LineChart } from "@/components/LineChart";
import { dt, grade, num, pct } from "@/lib/format";
import {
  aggregates, brandShare, confidence, describe, filterOptions, filterQS, ids, opportunities,
  parseFilters, PERIODS, pick, READINESS_WEIGHT, runWindow, score, scoreBy, WEIGHTS,
} from "@/lib/metrics";

type SP = Promise<Record<string, string | string[] | undefined>>;

function Delta({ now, before, digits = 1, unit = "", invert = false }: { now: number | null; before: number | null; digits?: number; unit?: string; invert?: boolean }) {
  if (now === null || before === null) return <>이전 기간 데이터 없음</>;
  const d = now - before;
  if (Math.abs(d) < 10 ** -digits / 2) return <>이전 대비 변화 없음</>;
  const good = invert ? d < 0 : d > 0;
  return <span className={good ? "up" : "down"}>이전 대비 {d > 0 ? "+" : ""}{d.toFixed(digits)}{unit}</span>;
}

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const opts = await filterOptions();
  const win = await runWindow(f);
  const runIds = [...new Set([...ids(win.current), ...ids(win.previous), ...ids(win.trend)])];
  const cells = await aggregates(runIds, f);
  const cur = pick(cells, ids(win.current));
  const all = score(cur);
  const before = score(pick(cells, ids(win.previous)));
  const conf = confidence(all);
  const engines = scoreBy(cur, "engine_code");
  const brands = all ? await brandShare(ids(win.current), f, all.n) : [];
  const opp = all ? await opportunities(ids(win.current), f) : { competitorOnly: [], uncited: [] };
  const trend = win.trend
    .map((r) => ({ label: `#${r.id}`, note: `공식 수집 #${r.id} · ${dt(r.finished_at)}`, m: score(pick(cells, [r.id]))! }))
    .filter((t) => t.m);
  const palette = await brandPalette();
  const maxSov = Math.max(0.0001, ...brands.map((b) => b.sov));
  const qs = filterQS(f);
  const scope = describe(f, opts.engines);
  const last = win.current[0];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>대시보드</h1>
          <div className="sub">
            {last ? `기준: ${win.label} · ${dt(last.finished_at)}` : "선택한 기간에 공식 수집 결과가 없습니다."}
            {scope && ` · ${scope}`}
          </div>
        </div>
        <RunPanel compact canRun={await allowed("runs.execute")} />
      </div>
      <FilterBar value={f} periods={PERIODS} engines={opts.engines} products={opts.products} />

      {!all ? (
        <div className="card">
          <p>{win.current.length ? "선택한 조건에 맞는 응답이 없습니다. 필터를 바꿔 보세요." : "첫 수집을 실행하면 GEO Score와 지표가 표시됩니다."}</p>
          {!win.current.length && (
            <p className="sub">API 키 없이 화면을 확인하려면 <code>MOCK_MODE=1</code>로 워커를 실행하세요 (README 참고).</p>
          )}
        </div>
      ) : (
        <div className="stack">
          <div className="grid g12">
            <Link href={`/score${qs}`} className="card" style={{ color: "inherit", textDecoration: "none" }}>
              <div className="row between">
                <h2 style={{ margin: 0 }}>GEO Score</h2>
                {conf.low && <span className="badge amber" title={conf.reasons.join(", ")}>신뢰도 낮음</span>}
              </div>
              <Gauge value={all.geo_score} label="GEO Score">
                <div className="sub"><Delta now={all.geo_score} before={before?.geo_score ?? null} /> · 분해 보기 →</div>
              </Gauge>
            </Link>
            <div className="card">
              <h2>GEO Score 추이 <span className="sub" style={{ fontWeight: 400 }}>공식 수집만{scope && ` · ${scope}`}</span></h2>
              <LineChart title="GEO Score 추이" max={100} height={210} labels={trend.map((t) => t.label)} notes={trend.map((t) => t.note)}
                         series={[{ name: "GEO Score", color: "var(--c1)", values: trend.map((t) => t.m.geo_score), strong: true }]} />
            </div>
          </div>

          <div className="grid g3">
            <Tile color={AREA.visibility} label="언급률 (중요도 가중)" value={pct(all.mention_rate)} ratio={all.mention_rate} trend={trend.map((t) => t.m.mention_rate)}
                  delta={<><Delta now={all.mention_rate * 100} before={before ? before.mention_rate * 100 : null} unit="%p" /> · 엔진 커버리지 {pct(all.engine_coverage)}</>} />
            <Tile color={AREA.citation} label="자사 도메인 인용률" value={pct(all.citation_rate)} ratio={all.citation_rate} trend={trend.map((t) => t.m.citation_rate)}
                  delta={<><Delta now={all.citation_rate * 100} before={before ? before.citation_rate * 100 : null} unit="%p" /> · 응답 {all.n}건</>} />
            <Tile color={AREA.competitive} label="SOV (위치 가중)" value={pct(all.sov)} ratio={all.sov} trend={trend.map((t) => t.m.sov)}
                  delta={<><Delta now={all.sov * 100} before={before ? before.sov * 100 : null} unit="%p" /> · 평균 {num(all.avg_position)}위</>} />
          </div>

          <div className="card">
            <div className="row between"><h2>100점 중 어디서 얻고 잃었나</h2><Link href={`/score${qs}`}>산식·변동 원인</Link></div>
            <Earned parts={[
              { label: "가시성", weight: WEIGHTS.visibility, score: all.visibility, color: AREA.visibility },
              { label: "인용", weight: WEIGHTS.citation, score: all.citation, color: AREA.citation },
              { label: "경쟁력", weight: WEIGHTS.competitive, score: all.competitive, color: AREA.competitive },
              { label: "인식", weight: WEIGHTS.perception, score: all.perception, color: AREA.perception },
              ...(all.readiness != null ? [{ label: "AI 준비도", weight: READINESS_WEIGHT, score: all.readiness, color: AREA.readiness }] : []),
            ]} />
            <div className="sub" style={{ marginTop: 10 }}>
              칸 너비는 배점, 진한 부분은 얻은 점수입니다. 감성 {num(all.sentiment, 2)} · 규제 위험 표현 지수 {pct(all.risk_rate, 1)}
              {all.readiness == null && <> · <Link href="/audit">AI 준비도</Link>는 사이트 진단 결과가 없어 빼고 나머지 80점을 100점으로 환산</>}
            </div>
          </div>

          <div className="card">
            <div className="row between">
              <h2>기회 프롬프트</h2>
              <Link href={`/opportunities${qs}`}>전체 보기 (경쟁사만 {opp.competitorOnly.length} · 미인용 {opp.uncited.length})</Link>
            </div>
            <div className="sub" style={{ marginBottom: 8 }}>경쟁사는 답변에 나오는데 우리는 한 번도 나오지 않은 질문 (중요도 × 경쟁사 등장률 순)</div>
            {opp.competitorOnly.length === 0 ? (
              <p className="muted">해당하는 프롬프트가 없습니다.</p>
            ) : (
              <table>
                <thead>
                  <tr><th>프롬프트</th><th>상품</th><th>경쟁사 등장률</th><th>주로 언급된 경쟁사</th><th>빠진 엔진</th></tr>
                </thead>
                <tbody>
                  {opp.competitorOnly.slice(0, 5).map((o) => (
                    <tr key={o.id}>
                      <td><Link href={`/prompts/${o.id}`}>{o.text}</Link></td>
                      <td>{o.product}</td>
                      <td style={{ minWidth: 150 }}><CellBar value={o.comp / o.n} color="var(--c2)" text={pct(o.comp / o.n)} tip={`답변 ${o.n}건 중 ${o.comp}건에 경쟁사 등장`} /></td>
                      <td>{o.competitors.slice(0, 3).join(", ")}</td>
                      <td className="sub">{o.engines.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="grid g21">
            <div className="card">
              <h2>엔진별 성적 <span className="sub" style={{ fontWeight: 400 }}>막대는 모두 0–100 기준</span></h2>
              <div style={{ overflowX: "auto" }}><table>
                <thead>
                  <tr><th>엔진</th><th>점수</th><th>언급률</th><th>인용률</th><th>SOV</th></tr>
                </thead>
                <tbody>
                  {opts.engines.filter((e) => engines.get(e.code)).map((e) => {
                    const m = engines.get(e.code)!;
                    return (
                      <tr key={e.code}>
                        <td>
                          <Link href={filterQS({ ...f, engine: e.code, channel: "" }) || "/"}>{e.label}</Link>{" "}
                          <span className="badge">{e.channel === "api" ? "API" : "화면"}</span>
                        </td>
                        <td><CellBar color={gradeColor(m.geo_score)} value={m.geo_score / 100} text={num(m.geo_score, 0)} /></td>
                        <td><CellBar value={m.mention_rate} text={pct(m.mention_rate)} /></td>
                        <td><CellBar color={AREA.citation} value={m.citation_rate} text={pct(m.citation_rate)} /></td>
                        <td><CellBar color={AREA.competitive} value={m.sov} text={pct(m.sov)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            </div>
            <div className="card">
              <div className="row between"><h2>경쟁사 SOV</h2><Link href="/competition">자세히</Link></div>
              <HBars max={maxSov} labelWidth={96} textWidth={48} rows={brands.map((b) => ({
                key: b.name, label: b.is_own ? <b>{b.name}</b> : b.name, value: b.sov, color: palette.byName.get(b.name), text: pct(b.sov, 1),
                tip: `SOV ${pct(b.sov, 1)} · 언급률 ${pct(b.mention_rate)} · 평균 ${num(b.avg_position)}위`,
              }))} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
