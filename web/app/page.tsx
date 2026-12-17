import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { RunPanel } from "@/components/RunPanel";
import { allowed } from "@/lib/auth";
import { Bar, Trend } from "@/components/Trend";
import { dt, grade, num, pct } from "@/lib/format";
import {
  aggregates, brandShare, confidence, describe, filterOptions, filterQS, ids, opportunities,
  parseFilters, PERIODS, pick, runWindow, score, scoreBy,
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
    .map((r) => ({ label: `#${r.id}`, s: score(pick(cells, [r.id])) }))
    .filter((t) => t.s)
    .map((t) => ({ label: t.label, value: t.s!.geo_score }));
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
          <div className="grid g4">
            <Link href={`/score${qs}`} className="card kpi" style={{ color: "inherit" }}>
              <div className="label">
                GEO Score (등급 {grade(all.geo_score)}){" "}
                {conf.low && <span className="badge amber" title={conf.reasons.join(", ")}>신뢰도 낮음</span>}
              </div>
              <div className="score-big">{num(all.geo_score, 0)}</div>
              <div className="delta"><Delta now={all.geo_score} before={before?.geo_score ?? null} /> · 분해 보기 →</div>
            </Link>
            <div className="card kpi">
              <div className="label">언급률 (중요도 가중)</div>
              <div className="value">{pct(all.mention_rate)}</div>
              <div className="delta">
                <Delta now={all.mention_rate * 100} before={before ? before.mention_rate * 100 : null} unit="%p" /> · 엔진 커버리지 {pct(all.engine_coverage)}
              </div>
            </div>
            <div className="card kpi">
              <div className="label">자사 도메인 인용률</div>
              <div className="value">{pct(all.citation_rate)}</div>
              <div className="delta">
                <Delta now={all.citation_rate * 100} before={before ? before.citation_rate * 100 : null} unit="%p" /> · 응답 {all.n}건
              </div>
            </div>
            <div className="card kpi">
              <div className="label">SOV (위치 가중)</div>
              <div className="value">{pct(all.sov)}</div>
              <div className="delta">
                <Delta now={all.sov * 100} before={before ? before.sov * 100 : null} unit="%p" /> · 평균 {num(all.avg_position)}위
              </div>
            </div>
          </div>

          <div className="grid g2">
            <div className="card">
              <h2>GEO Score 추이 (공식 수집만{scope && `, ${scope}`})</h2>
              <Trend points={trend} />
            </div>
            <div className="card">
              <div className="row between"><h2>점수 구성</h2><Link href={`/score${qs}`}>산식·변동 원인</Link></div>
              <table>
                <tbody>
                  {([
                    ["가시성 (30)", all.visibility],
                    ["인용 (20)", all.citation],
                    ["경쟁력 (20)", all.competitive],
                    ["인식 (10)", all.perception],
                  ] as const).map(([l, v]) => (
                    <tr key={l}>
                      <td style={{ width: 110 }}>{l}</td>
                      <td><Bar value={v / 100} /></td>
                      <td className="num" style={{ width: 50 }}>{num(v, 0)}</td>
                    </tr>
                  ))}
                  {all.readiness != null ? (
                    <tr>
                      <td><Link href="/audit">AI 준비도 (20)</Link></td>
                      <td><Bar value={all.readiness / 100} /></td>
                      <td className="num" style={{ width: 50 }}>{num(all.readiness, 0)}</td>
                    </tr>
                  ) : (
                    <tr>
                      <td><Link href="/audit">AI 준비도 (20)</Link></td>
                      <td colSpan={2} className="sub">사이트 진단 결과 없음 — 나머지 80점 만점을 100점으로 환산</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <div className="sub" style={{ marginTop: 8 }}>
                감성 {num(all.sentiment, 2)} · 규제 위험 표현 지수 {pct(all.risk_rate, 1)}
              </div>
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
                  <tr><th>프롬프트</th><th>상품</th><th className="num">경쟁사 등장</th><th>주로 언급된 경쟁사</th><th>빠진 엔진</th></tr>
                </thead>
                <tbody>
                  {opp.competitorOnly.slice(0, 5).map((o) => (
                    <tr key={o.id}>
                      <td><Link href={`/prompts/${o.id}`}>{o.text}</Link></td>
                      <td>{o.product}</td>
                      <td className="num">{o.comp}/{o.n}</td>
                      <td>{o.competitors.slice(0, 3).join(", ")}</td>
                      <td className="sub">{o.engines.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="grid g2">
            <div className="card">
              <h2>엔진별</h2>
              <table>
                <thead>
                  <tr><th>엔진</th><th className="num">점수</th><th className="num">언급률</th><th className="num">인용률</th><th className="num">SOV</th></tr>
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
                        <td className="num">{num(m.geo_score, 0)}</td>
                        <td className="num">{pct(m.mention_rate)}</td>
                        <td className="num">{pct(m.citation_rate)}</td>
                        <td className="num">{pct(m.sov)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card">
              <div className="row between"><h2>경쟁사 SOV</h2><Link href="/competition">자세히</Link></div>
              <table>
                <tbody>
                  {brands.map((b) => (
                    <tr key={b.name}>
                      <td style={{ width: 110 }}>{b.is_own ? <b>{b.name}</b> : b.name}</td>
                      <td><Bar value={b.sov / Math.max(...brands.map((x) => x.sov))} own={b.is_own} /></td>
                      <td className="num" style={{ width: 60 }}>{pct(b.sov, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
