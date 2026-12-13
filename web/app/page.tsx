import Link from "next/link";
import { RunPanel } from "@/components/RunPanel";
import { Bar, Trend } from "@/components/Trend";
import { dt, grade, num, pct } from "@/lib/format";
import { brandMetrics, latestOfficialRun, runMetrics, scoreTrend } from "@/lib/queries";

export default async function Dashboard() {
  const run = await latestOfficialRun();
  const trend = await scoreTrend();
  const metrics = run ? await runMetrics(run.id) : [];
  const brands = run ? await brandMetrics(run.id) : [];
  const all = metrics.find((m) => m.engine_code === "all");
  const prev = trend.length > 1 ? trend[trend.length - 2].score : null;
  const delta = all && prev !== null ? Number(all.geo_score) - prev : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>대시보드</h1>
          <div className="sub">
            {run ? `기준: 공식 수집 #${run.id} · ${dt(run.finished_at)}` : "아직 공식 수집 결과가 없습니다."}
          </div>
        </div>
        <RunPanel compact />
      </div>

      {!all ? (
        <div className="card">
          <p>첫 수집을 실행하면 GEO Score와 지표가 표시됩니다.</p>
          <p className="sub">
            API 키 없이 화면을 확인하려면 <code>MOCK_MODE=1</code>로 워커를 실행하세요 (README 참고).
          </p>
        </div>
      ) : (
        <div className="stack">
          <div className="grid g4">
            <div className="card kpi">
              <div className="label">GEO Score (등급 {grade(all.geo_score)})</div>
              <div className="score-big">{num(all.geo_score, 0)}</div>
              <div className="delta">
                {delta === null ? "이전 공식 수집 없음" : `이전 대비 ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`}
              </div>
            </div>
            <div className="card kpi">
              <div className="label">언급률 (중요도 가중)</div>
              <div className="value">{pct(all.mention_rate)}</div>
              <div className="delta">엔진 커버리지 {pct(all.engine_coverage)}</div>
            </div>
            <div className="card kpi">
              <div className="label">자사 도메인 인용률</div>
              <div className="value">{pct(all.citation_rate)}</div>
              <div className="delta">응답 {all.sample_count}건 기준</div>
            </div>
            <div className="card kpi">
              <div className="label">SOV (위치 가중)</div>
              <div className="value">{pct(all.sov)}</div>
              <div className="delta">평균 언급 순위 {num(all.avg_position)}위</div>
            </div>
          </div>

          <div className="grid g2">
            <div className="card">
              <h2>GEO Score 추이 (공식 수집만)</h2>
              <Trend points={trend.map((t) => ({ label: `#${t.id}`, value: t.score }))} />
            </div>
            <div className="card">
              <h2>점수 구성</h2>
              <table>
                <tbody>
                  {[
                    ["가시성 (30)", all.visibility],
                    ["인용 (20)", all.citation],
                    ["경쟁력 (20)", all.competitive],
                    ["인식 (10)", all.perception],
                  ].map(([l, v]) => (
                    <tr key={String(l)}>
                      <td style={{ width: 110 }}>{l}</td>
                      <td><Bar value={Number(v) / 100} /></td>
                      <td className="num" style={{ width: 50 }}>{num(v, 0)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>AI 준비도 (20)</td>
                    <td colSpan={2} className="sub">데모 미구현 — 나머지 80점 만점을 100점으로 환산</td>
                  </tr>
                </tbody>
              </table>
              <div className="sub" style={{ marginTop: 8 }}>
                감성 {num(all.sentiment, 2)} · 규제 위험 표현 발생률 {pct(all.risk_rate, 1)}
              </div>
            </div>
          </div>

          <div className="grid g2">
            <div className="card">
              <h2>엔진별</h2>
              <table>
                <thead>
                  <tr><th>엔진</th><th className="num">점수</th><th className="num">언급률</th><th className="num">인용률</th><th className="num">SOV</th></tr>
                </thead>
                <tbody>
                  {metrics.filter((m) => m.engine_code !== "all").map((m) => (
                    <tr key={m.engine_code}>
                      <td>{m.label} <span className="badge">{m.channel === "api" ? "API" : "화면"}</span></td>
                      <td className="num">{num(m.geo_score, 0)}</td>
                      <td className="num">{pct(m.mention_rate)}</td>
                      <td className="num">{pct(m.citation_rate)}</td>
                      <td className="num">{pct(m.sov)}</td>
                    </tr>
                  ))}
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
