"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type Estimate = {
  prompts: number;
  engines: string[];
  samples: number;
  calls: number;
  costUsd: number;
  minutes: number;
  monthUsedUsd: number;
  monthBudgetUsd: number;
  overBudget: boolean;
  mock?: boolean;
};
type Active = {
  run: { id: number; status: string; total_count: number; done_count: number; failed_count: number; scope: string } | null;
  engines?: { engine_code: string; label: string; done: number; failed: number }[];
};

const NO_RUN = "수집 실행 권한이 없습니다 (슈퍼 어드민·수집 실행자만 가능).";

const SCOPES = [
  { v: "core", l: "핵심 세트 전체" },
  { v: "explore", l: "탐색 세트" },
  { v: "selected", l: "선택한 프롬프트" },
];

/** Manual run (FR-COL-08): scope → estimate → run, then live progress with cancel. */
export function RunPanel({ compact = false, promptIds = [], canRun = true }: { compact?: boolean; promptIds?: number[]; canRun?: boolean }) {
  const idKey = promptIds.join(",");
  const router = useRouter();
  const [scope, setScope] = useState(promptIds.length ? "selected" : "core");
  const [official, setOfficial] = useState(true);
  const [est, setEst] = useState<Estimate | null>(null);
  const [active, setActive] = useState<Active>({ run: null });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hadRun = useRef(false);

  const poll = useCallback(async () => {
    const res = await fetch("/api/runs", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const data: Active = await res.json();
    if (hadRun.current && !data.run) router.refresh(); // a run just finished
    hadRun.current = Boolean(data.run);
    setActive(data);
  }, [router]);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 4000);
    return () => clearInterval(t);
  }, [poll]);

  useEffect(() => {
    if (compact) return;
    const q = new URLSearchParams({ scope });
    if (scope === "selected") q.set("prompt_ids", idKey);
    fetch(`/api/estimate?${q}`).then(async (r) => r.ok && setEst(await r.json()));
  }, [scope, compact, idKey]);

  async function start() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope: compact ? "core" : scope, official, promptIds }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setMsg(data.error ?? "실행하지 못했습니다.");
    if (data.via === "none") {
      setMsg(
        `수집 #${data.id}을(를) 대기열에 넣었습니다. 워커가 설정되지 않았으니 터미널에서 실행하세요: ` +
          `cd worker && uv run geo-worker run --run-id ${data.id}`,
      );
    }
    poll();
  }

  async function cancel(id: number) {
    await fetch(`/api/runs/${id}/cancel`, { method: "POST" });
    poll();
  }

  const run = active.run;
  if (run) {
    const pctDone = run.total_count ? Math.round(((run.done_count + run.failed_count) / run.total_count) * 100) : 0;
    return (
      <div className="card stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>
            수집 #{run.id} {run.status === "queued" ? "대기 중" : run.status === "cancel_requested" ? "취소 중" : "실행 중"}
          </h2>
          <button className="btn danger" onClick={() => cancel(run.id)} disabled={!canRun || run.status === "cancel_requested"}>
            실행 취소
          </button>
        </div>
        <div className="bar"><span style={{ width: `${pctDone}%` }} /></div>
        <div className="sub">
          {run.done_count + run.failed_count} / {run.total_count || "?"}건 ({pctDone}%) · 실패 {run.failed_count}건
        </div>
        {!compact && active.engines && active.engines.length > 0 && (
          <table>
            <tbody>
              {active.engines.map((e) => (
                <tr key={e.engine_code}>
                  <td>{e.label}</td>
                  <td className="num">{e.done}건</td>
                  <td className="num">{e.failed ? <span className="badge red">실패 {e.failed}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  if (compact) {
    return (
      <div className="row">
        <button className="btn primary" onClick={start} disabled={busy || !canRun} title={canRun ? undefined : NO_RUN}>지금 수집 실행</button>
        {msg && <span className="sub">{msg}</span>}
      </div>
    );
  }

  return (
    <div className="card stack">
      <h2>수동 실행</h2>
      <div className="row">
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          {SCOPES.filter((s) => s.v !== "selected" || promptIds.length).map((s) => (
            <option key={s.v} value={s.v}>{s.l}</option>
          ))}
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={official && scope === "core"}
            disabled={scope !== "core"}
            onChange={(e) => setOfficial(e.target.checked)}
          />
          공식 점수에 반영
        </label>
      </div>
      {scope !== "core" && <div className="sub">핵심 세트 전체가 아닌 실행은 &lsquo;참고 실행&rsquo;으로 저장되고 추이에서 빠집니다.</div>}
      {est && (
        <table>
          <tbody>
            <tr><td>대상</td><td className="num">프롬프트 {est.prompts}개 × 엔진 {est.engines.length}개 × {est.samples}회</td></tr>
            <tr><td>호출 수</td><td className="num">{est.calls.toLocaleString()}건</td></tr>
            <tr><td>예상 시간</td><td className="num">약 {est.minutes}분</td></tr>
            <tr><td>예상 비용</td><td className="num">{est.mock ? "$0 (목업 모드)" : `약 $${est.costUsd.toFixed(2)}`}</td></tr>
            <tr>
              <td>이번 달 사용</td>
              <td className="num">${est.monthUsedUsd.toFixed(2)} / ${est.monthBudgetUsd.toFixed(0)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {est?.mock && <div className="notice">목업 모드입니다. 실제 AI 엔진을 호출하지 않고 가짜 답변으로 흐름만 확인합니다. 설정 → API 키·수집 모드에서 바꿀 수 있습니다.</div>}
      {est && est.engines.length === 0 && <div className="notice">켜진 엔진이 없습니다. 설정 화면에서 API 키를 입력하세요.</div>}
      {est?.overBudget && <div className="error">이번 달 사용 한도를 넘어 실행할 수 없습니다.</div>}
      <div>
        <button className="btn primary" onClick={start} disabled={!canRun || busy || !est || est.overBudget || est.calls === 0} title={canRun ? undefined : NO_RUN}>
          지금 실행
        </button>
      </div>
      {!canRun && <div className="readonly-note">{NO_RUN}</div>}
      {msg && <div className="notice">{msg}</div>}
    </div>
  );
}
