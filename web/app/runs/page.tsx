import "@/lib/env";
import { connection } from "next/server";
import { Split } from "@/components/Charts";
import { RunPanel } from "@/components/RunPanel";
import { allowed } from "@/lib/auth";
import { sql } from "@/lib/db";
import { errorHint } from "@/lib/errors";
import { dt, RUN_STATUS, RUN_TYPE, SCOPE, usd } from "@/lib/format";

const TONE: Record<string, string> = { done: "green", failed: "red", running: "blue", queued: "blue", canceled: "", cancel_requested: "amber" };

export default async function Runs() {
  await connection();
  const runs = await sql()`select * from runs order by id desc limit 50`;
  // Failed answers grouped by reason (task ids differ per answer, so they are cut out).
  const errors = await sql()<{ run_id: number; error: string; n: number; engines: string[] }[]>`
    select r.run_id, regexp_replace(coalesce(r.error, '알 수 없는 오류'), '[0-9a-f]{8}-[0-9a-f-]{27}', '…', 'g') as error,
           count(*)::int as n, array_agg(distinct e.label) as engines
    from responses r join engines e on e.code = r.engine_code
    where r.status = 'error' and r.run_id = any(${runs.map((r) => r.id)})
    group by 1, 2 order by n desc`;
  const failures = runs.map((r) => ({ run: r, list: errors.filter((e) => e.run_id === r.id) })).filter((x) => x.list.length).slice(0, 5);
  const audit = await sql()`select * from audit_log order by id desc limit 15`;
  const schedule = process.env.SCHEDULE_LABEL ?? "매주 월요일 02:00 (KST) · GitHub Actions";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>수집 실행·이력</h1>
          <div className="sub">정기 수집: {schedule}</div>
        </div>
      </div>
      <div className="stack">
        <RunPanel canRun={await allowed("runs.execute")} />
        <div className="card">
          <h2>최근 수집 이력</h2>
          <div style={{ overflowX: "auto" }}><table>
            <thead>
              <tr>
                <th>#</th><th>유형</th><th>범위</th><th>점수 반영</th><th>상태</th><th className="num">진행</th>
                <th className="num">비용</th><th>실행자</th><th>시작</th><th>종료</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{RUN_TYPE[r.run_type]}</td>
                  <td>{SCOPE[r.scope]}</td>
                  <td>{r.official ? <span className="badge blue">공식</span> : <span className="badge">참고</span>}</td>
                  <td>
                    <span className={`badge ${TONE[r.status] ?? ""}`}>{RUN_STATUS[r.status]}</span>
                    {r.error && <div className="sub" title={r.error}>{String(r.error).split("\n")[0].slice(0, 60)}</div>}
                  </td>
                  <td className="num" style={{ minWidth: 130 }}>
                    {r.done_count}/{r.total_count}{r.failed_count ? ` (실패 ${r.failed_count})` : ""}
                    <div style={{ marginTop: 4 }}><Split thin parts={[
                      { key: "ok", name: "성공", value: r.done_count, color: "var(--c1)" },
                      { key: "fail", name: "실패", value: r.failed_count, color: "var(--red)" },
                      { key: "rest", name: "남음", value: Math.max(0, r.total_count - r.done_count - r.failed_count), color: "#eef0f3" },
                    ]} /></div>
                  </td>
                  <td className="num">{usd(r.cost_usd)}</td>
                  <td>{r.requested_by}</td>
                  <td>{dt(r.started_at ?? r.created_at)}</td>
                  <td>{dt(r.finished_at)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
        {failures.length > 0 && (
          <div className="card stack" id="failures">
            <div>
              <h2>실패 원인</h2>
              <div className="sub">실패가 있는 최근 수집 5개입니다. 같은 이유끼리 묶어 보여 줍니다.</div>
            </div>
            {failures.map(({ run, list }, i) => (
              <details key={run.id} open={i === 0}>
                <summary>#{run.id} · {dt(run.started_at ?? run.created_at)} · 실패 {list.reduce((n, e) => n + e.n, 0)}건</summary>
                {list.slice(0, 8).map((e) => (
                  <div key={e.error} style={{ marginTop: 12 }}>
                    <div><b>{e.n}건</b> <span className="sub">{e.engines.join(", ")}</span></div>
                    {errorHint(e.error) && <div>{errorHint(e.error)}</div>}
                    <div className="sub" style={{ overflowWrap: "anywhere" }}>원문: {e.error.slice(0, 400)}</div>
                  </div>
                ))}
              </details>
            ))}
          </div>
        )}
        <div className="card">
          <h2>감사 로그</h2>
          <div style={{ overflowX: "auto" }}><table>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td style={{ width: 140 }}>{dt(a.created_at)}</td>
                  <td style={{ width: 100 }}>{a.actor}</td>
                  <td style={{ width: 120 }}>{a.action}</td>
                  <td className="sub">{JSON.stringify(a.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      </div>
    </>
  );
}
