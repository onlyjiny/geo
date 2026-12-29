import { Legend, Split, TableView, tint } from "@/components/Charts";
import { LineChart } from "@/components/LineChart";
import { Guard } from "@/components/ReadOnly";
import Link from "next/link";
import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { sql } from "@/lib/db";
import { pct, usd } from "@/lib/format";
import { CHANNEL_LABEL } from "@/lib/engines";
import { effective } from "@/lib/settings";
import { savePlain } from "../actions";

const STORAGE_LIMIT_MB = 512; // Neon free plan
const WARN = 0.8;

function Meter({ ratio }: { ratio: number }) {
  const cls = ratio >= 1 ? "meter over" : ratio >= WARN ? "meter warn" : "meter";
  return <div className={cls}><span style={{ width: `${Math.min(100, ratio * 100)}%` }} /></div>;
}

const mb = (bytes: number) => bytes / 1024 / 1024;

export default async function Usage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const s = await effective();
  const budget = Number(s.MONTHLY_BUDGET_USD) || 0;
  const db = sql();
  // Months are counted in KST.
  const month = db`date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'`;
  const [[cur], [prev], engines, trend, [size], [prompts], [time]] = await Promise.all([
    db`select count(*)::int as n, count(*) filter (where status = 'error')::int as failed,
              coalesce(sum(cost_usd), 0)::float as cost
       from responses where created_at >= ${month}`,
    db`select count(*)::int as n, coalesce(sum(cost_usd), 0)::float as cost from responses
       where created_at >= ${month} - interval '1 month' and created_at < ${month}`,
    db`select e.code, e.label, e.channel, e.active,
              count(r.id)::int as n, count(r.id) filter (where r.status = 'error')::int as failed,
              coalesce(sum(r.cost_usd), 0)::float as cost
       from engines e left join responses r on r.engine_code = e.code and r.created_at >= ${month}
       group by e.code order by n desc, e.sort_order`,
    db`select to_char(date_trunc('month', created_at at time zone 'Asia/Seoul'), 'YYYY-MM') as m,
              count(*)::int as n, coalesce(sum(cost_usd), 0)::float as cost
       from responses where created_at >= ${month} - interval '5 months'
       group by 1 order by 1`,
    db`select pg_database_size(current_database())::float as bytes,
              (select pg_total_relation_size('responses'))::float as answers`,
    db`select count(*) filter (where set_type = 'core')::int as core, count(*) filter (where set_type = 'explore')::int as explore
       from prompts where active and deleted_at is null`,
    db`select coalesce(sum(extract(epoch from finished_at - started_at)), 0)::float as secs, count(*)::int as runs
       from runs where started_at >= ${month} and finished_at is not null`,
  ]);

  const change = prev.n ? (cur.n - prev.n) / prev.n : null;
  const costRatio = budget ? cur.cost / budget : 0;
  const storeRatio = mb(size.bytes) / STORAGE_LIMIT_MB;
  const maxN = Math.max(1, ...engines.map((e) => e.n));
  const maxTrend = Math.max(1, ...trend.map((t) => t.n));
  const warnings = [
    costRatio >= WARN && `API 비용이 월 한도의 ${pct(costRatio)}입니다.`,
    storeRatio >= WARN && `저장 용량이 무료 한도의 ${pct(storeRatio)}입니다. 오래된 원문 정리를 검토하세요.`,
  ].filter(Boolean);

  return (
    <>
      <Flash msg={msg} />
      {warnings.length > 0 && <div className="error">{warnings.join(" ")}</div>}
      {s.MOCK_MODE === "1" && <div className="notice">지금은 목업 모드라 수집 건수만 늘고 비용은 $0으로 기록됩니다.</div>}

      <div className="grid g4">
        <div className="card kpi tinted" style={tint("var(--c1)")}>
          <div className="label">이번 달 수집 응답</div>
          <div className="value">{cur.n.toLocaleString()}</div>
          <div className="delta">
            {change === null ? "지난달 기록 없음" : `지난달 대비 ${change >= 0 ? "▲" : "▼"} ${pct(Math.abs(change))}`}
            {cur.failed > 0 && ` · 실패 ${cur.failed.toLocaleString()}건`}
          </div>
        </div>
        <div className="card kpi tinted" style={tint("var(--c7)")}>
          <div className="label">API 호출 비용</div>
          <div className="value">{usd(cur.cost)}</div>
          <div className="delta">{budget ? `월 한도 $${budget}의 ${pct(costRatio)}` : "월 한도 없음"}</div>
        </div>
        <div className="card kpi tinted" style={tint("var(--c3)")}>
          <div className="label">수집 소요 시간</div>
          <div className="value">{time.secs < 60 ? `${Math.round(time.secs)}초` : `${Math.round(time.secs / 60).toLocaleString()}분`}</div>
          <div className="delta">이번 달 실행 {time.runs}회</div>
        </div>
        <div className="card kpi tinted" style={tint("var(--c4)")}>
          <div className="label">원문 보관</div>
          <div className="value">{mb(size.answers).toFixed(1)}MB</div>
          <div className="delta">DB 전체 {mb(size.bytes).toFixed(0)}MB / {STORAGE_LIMIT_MB}MB</div>
        </div>
      </div>

      <div className="split">
        <div className="card">
          <h2>엔진별 수집량 (이번 달)</h2>
          <Legend items={[{ name: "성공", color: "var(--c1)" }, { name: "실패", color: "var(--red)" }]} />
          <table>
            <thead><tr><th>엔진</th><th>채널</th><th style={{ width: "30%" }}>응답</th><th className="num">실패율</th><th className="num">비용</th></tr></thead>
            <tbody>
              {engines.map((e) => (
                <tr key={e.code} style={e.active ? undefined : { opacity: 0.55 }}>
                  <td>{e.label}</td>
                  <td className="sub nowrap">{CHANNEL_LABEL[e.channel as "api" | "browser"]}</td>
                  <td>
                    <div className="row" style={{ gap: 8 }}>
                      <div style={{ flex: 1 }}><div style={{ width: `${(e.n / maxN) * 100}%` }}>
                        {e.n > 0 && <Split thin parts={[
                          { key: "ok", name: "성공", value: e.n - e.failed, color: "var(--c1)" }, { key: "fail", name: "실패", value: e.failed, color: "var(--red)" },
                        ]} />}
                      </div></div>
                      <span className="num" style={{ minWidth: 48 }}>{e.n.toLocaleString()}</span>
                    </div>
                  </td>
                  <td className="num">{e.n ? pct(e.failed / e.n, 1) : "–"}</td>
                  <td className="num">{usd(e.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub">
            활성 프롬프트 핵심 {prompts.core}개 · 탐색 {prompts.explore}개.
            엔진 단가와 반복 횟수는 <Link href="/settings/engines">AI 엔진·채널</Link>에서 바꿉니다.
          </p>
        </div>

        <div className="stack">
          <Guard perm="system.edit"><form action={savePlain} className="card stack">
            <input type="hidden" name="_back" value="/settings/usage" />
            <h2>월 한도</h2>
            <div className="stack" style={{ gap: 6 }}>
              <div className="row between"><span>API 비용 예산</span><span className="num">{usd(cur.cost)} / ${budget}</span></div>
              <Meter ratio={costRatio} />
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <div className="row between"><span>저장 용량 (Neon 무료)</span><span className="num">{mb(size.bytes).toFixed(0)} / {STORAGE_LIMIT_MB}MB</span></div>
              <Meter ratio={storeRatio} />
            </div>
            <div className="row between"><span>수집 실행 시간 (GitHub Actions)</span><span className="sub">공개 저장소 무료</span></div>
            <label className="field">
              <span>API 비용 월 한도 (USD)</span>
              <div className="row">
                <input type="number" name="MONTHLY_BUDGET_USD" min={0} step="1" defaultValue={s.MONTHLY_BUDGET_USD} style={{ flex: 1 }} />
                <button className="btn primary">저장</button>
              </div>
            </label>
            <div className="sub">
              실행 전 예상 비용이 남은 한도를 넘으면 수집을 시작하지 않습니다. 한도의 80%를 넘으면 이 화면 위에 경고를 띄웁니다.
            </div>
          </form></Guard>

          <div className="card">
            <h2>월별 추이</h2>
            {trend.length > 0 && (
              <>
                <div className="section-label">수집 응답</div>
                <LineChart title="월별 수집 응답" fmt="int" height={160} labels={trend.map((t) => t.m)}
                           series={[{ name: "응답", color: "var(--c1)", strong: true, values: trend.map((t) => t.n) }]} />
                <div className="section-label" style={{ marginTop: 12 }}>API 비용</div>
                <LineChart title="월별 API 비용" fmt="usd" height={160} labels={trend.map((t) => t.m)} refs={budget && Math.max(...trend.map((t) => t.cost)) > budget * 0.5 ? [{ at: budget, label: `월 한도 $${budget}` }] : []}
                           series={[{ name: "비용", color: "var(--c7)", strong: true, values: trend.map((t) => t.cost) }]} />
              </>
            )}
            <TableView><table>
              <thead><tr><th>월</th><th style={{ width: "45%" }}>응답</th><th className="num">비용</th></tr></thead>
              <tbody>
                {trend.length === 0 && <tr><td colSpan={3} className="sub">기록이 없습니다.</td></tr>}
                {trend.map((t) => (
                  <tr key={t.m}>
                    <td>{t.m}</td>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <div className="meter" style={{ flex: 1 }}><span style={{ width: `${(t.n / maxTrend) * 100}%` }} /></div>
                        <span className="num" style={{ minWidth: 48 }}>{t.n.toLocaleString()}</span>
                      </div>
                    </td>
                    <td className="num">{usd(t.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table></TableView>
          </div>
        </div>
      </div>
    </>
  );
}
