import { Guard } from "@/components/ReadOnly";
import Link from "next/link";
import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { RunPanel } from "@/components/RunPanel";
import { allowed } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dt, pct, RUN_STATUS, RUN_TYPE, SCOPE } from "@/lib/format";
import { describe, FREQ_LABEL, WEEKDAYS, type Sched } from "@/lib/schedule";
import { effective, PLAIN_DEFS } from "@/lib/settings";
import { savePlain } from "../actions";
import { saveSchedule } from "./actions";

const SET_LABEL: Record<string, string> = { core: "핵심 세트 (공식 점수)", explore: "탐색 세트 (참고)" };

function duration(a?: Date | null, b?: Date | null) {
  if (!a || !b) return "–";
  const m = Math.round((b.getTime() - a.getTime()) / 60000);
  if (m < 1) return "1분 미만";
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

export default async function Schedule({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const s = await effective();
  const samples = Number(s.SAMPLES) || 3;
  const [schedules, engines, sets, runs] = await Promise.all([
    sql()`select * from schedules where project_id = 1 order by set_type`,
    sql()`select code, samples, unit_cost_usd::float as unit from engines where enabled`,
    sql()`select set_type, count(*)::int as n from prompts where project_id = 1 and active and deleted_at is null group by set_type`,
    sql()`select * from runs order by id desc limit 8`,
  ]);
  const promptsIn = (t: string) => sets.find((x) => x.set_type === t)?.n ?? 0;
  const callsFor = (t: string) => engines.reduce((n, e) => n + promptsIn(t) * (e.samples ?? samples), 0);
  const costFor = (t: string) => s.MOCK_MODE === "1" ? 0 : engines.reduce((c, e) => c + e.unit * promptsIn(t) * (e.samples ?? samples), 0);
  const upcoming = schedules.filter((x) => x.enabled && x.next_run_at).sort((a, b) => a.next_run_at - b.next_run_at);
  const plain = (k: string) => PLAIN_DEFS.find((d) => d.key === k)!;

  return (
    <>
      <Flash msg={msg} />
      <div className="card stack">
        <div>
          <h2>수집 주기</h2>
          <div className="sub">시각은 한국 시간입니다. GitHub Actions가 매시 정각 몇 분 뒤에 확인해 시작하므로 실제 시작은 최대 1시간 정도 늦어질 수 있습니다.</div>
        </div>
        <Guard perm="schedule.edit"><div className="grid g2">
          {schedules.map((x) => (
            <form key={x.id} action={saveSchedule} className="card stack" style={{ background: "#fafbfc" }}>
              <input type="hidden" name="id" value={x.id} />
              <div className="row between">
                <b>{SET_LABEL[x.set_type]}</b>
                <label className="check"><input type="checkbox" name="enabled" defaultChecked={x.enabled} aria-label={`${SET_LABEL[x.set_type]} 정기 수집 사용`} /> 정기 수집 사용</label>
              </div>
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                <label className="field"><span>주기</span>
                  <select name="frequency" defaultValue={x.frequency}>
                    {Object.entries(FREQ_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
                <label className="field"><span>요일 (매주·격주)</span>
                  <select name="weekday" defaultValue={x.weekday}>
                    {WEEKDAYS.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}요일</option>)}
                  </select>
                </label>
                <label className="field"><span>날짜 (매월)</span>
                  <select name="day_of_month" defaultValue={x.day_of_month}>
                    {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}일</option>)}
                  </select>
                </label>
                <label className="field"><span>시각</span>
                  <select name="hour" defaultValue={x.hour}>
                    {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
                  </select>
                </label>
              </div>
              <div className="row between">
                <span className="sub">
                  {x.enabled ? `${describe(x as Sched)} · 다음 ${x.next_run_at ? dt(x.next_run_at) : "다음 확인 때 계획"}` : "꺼짐"}
                  {x.last_run_at && ` · 마지막 ${dt(x.last_run_at)}`}
                </span>
                <button className="btn primary">저장</button>
              </div>
            </form>
          ))}
        </div></Guard>
      </div>

      <Guard perm="schedule.edit"><form action={savePlain} className="card stack">
        <input type="hidden" name="_back" value="/settings/schedule" />
        <h2>수집 조건</h2>
        <div className="form-grid">
          {(["SAMPLES", "CONCURRENCY", "RETRIES"] as const).map((k) => (
            <label key={k} className="field">
              <span>{plain(k).label}</span>
              <input type="number" name={k} min={k === "RETRIES" ? 0 : 1} max={k === "SAMPLES" ? 5 : k === "RETRIES" ? 3 : 8} defaultValue={s[k]} />
              <span className="sub">{plain(k).help}</span>
            </label>
          ))}
          <div className="field">
            <span>수집 지역</span>
            <input type="text" value="대한민국 · 한국어" disabled readOnly />
            <span className="sub">웹 화면은 한국 위치, API는 한국 사용자 위치로 검색합니다</span>
          </div>
        </div>
        <div><button className="btn primary">저장</button></div>
      </form></Guard>

      <div className="card">
        <h2>다음 실행</h2>
        <table>
          <thead><tr><th>실행</th><th>세트</th><th className="num">엔진</th><th>예정 시각</th><th className="num">예상 건수</th><th className="num">예상 비용</th></tr></thead>
          <tbody>
            {upcoming.length === 0 && <tr><td colSpan={6} className="sub">예정된 정기 수집이 없습니다.</td></tr>}
            {upcoming.map((x) => (
              <tr key={x.id}>
                <td>정기 수집</td>
                <td>{SET_LABEL[x.set_type]} · 프롬프트 {promptsIn(x.set_type)}개</td>
                <td className="num">{engines.length}개</td>
                <td>{dt(x.next_run_at)}</td>
                <td className="num">{callsFor(x.set_type).toLocaleString()}건</td>
                <td className="num">{s.MOCK_MODE === "1" ? "$0 (목업)" : `약 $${costFor(x.set_type).toFixed(2)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <RunPanel canRun={await allowed("runs.execute")} />

      <div className="card">
        <div className="card-head">
          <h2>최근 수집 이력</h2>
          <Link href="/runs">전체 이력·감사 로그</Link>
        </div>
        <table>
          <thead><tr><th>실행</th><th>범위</th><th>시작</th><th className="num">소요</th><th className="num">성공률</th><th>상태</th><th>실행자</th></tr></thead>
          <tbody>
            {runs.map((r) => {
              const total = r.done_count + r.failed_count;
              return (
                <tr key={r.id}>
                  <td>#{r.id} {RUN_TYPE[r.run_type]}{r.official ? "" : " (참고)"}</td>
                  <td>{SCOPE[r.scope]}</td>
                  <td>{r.started_at ? dt(r.started_at) : "–"}</td>
                  <td className="num">{duration(r.started_at, r.finished_at)}</td>
                  <td className="num">{total ? pct(r.done_count / total) : "–"}</td>
                  <td>
                    <span className={`badge ${r.status === "done" ? (r.failed_count ? "amber" : "green") : r.status === "failed" ? "red" : "blue"}`}>
                      {r.status === "done" && r.failed_count ? "일부 실패" : RUN_STATUS[r.status]}
                    </span>
                  </td>
                  <td className="sub">{r.requested_by}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
