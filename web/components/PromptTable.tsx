"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bulkPrompts, deletePrompt } from "@/app/prompts/actions";
import { RunPanel } from "./RunPanel";

export type PromptRow = {
  id: number;
  text: string;
  product_group: string;
  intent: string;
  importance: number;
  active: boolean;
  rates: Record<string, number> | null;
};

type Action = Parameters<typeof bulkPrompts>[0];

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Prompt list with selection: bulk include/exclude, move set, delete/restore, and run the selected prompts. */
export function PromptTable({ rows, engines, set, canEdit = true, canRun = true }: {
  rows: PromptRow[]; engines: { code: string; label: string }[]; set: string; canEdit?: boolean; canRun?: boolean;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<number[]>([]);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const [showRun, setShowRun] = useState(false);
  const deleted = set === "deleted";
  const all = rows.length > 0 && sel.length === rows.length;
  const selectable = canEdit || canRun;
  const off = !sel.length || pending || !canEdit;

  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const act = (a: Action, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    start(async () => {
      const r = await bulkPrompts(a, sel);
      setMsg("error" in r ? String(r.error) : `${r.ok}개 처리했습니다.`);
      setSel([]);
      setShowRun(false);
      router.refresh();
    });
  };

  return (
    <div className="stack">
      {!selectable && <div className="readonly-note">보기 전용입니다. 프롬프트 추가·수정·실행은 슈퍼 어드민과 수집 실행자만 할 수 있습니다.</div>}
      {selectable && <div className="card row" style={{ flexWrap: "wrap", gap: 8, position: "sticky", top: 0, zIndex: 1 }}>
        <b style={{ marginRight: 8 }}>{sel.length}개 선택</b>
        {deleted ? (
          <button className="btn" disabled={off} onClick={() => act("restore")}>복원</button>
        ) : (
          <>
            <button className="btn primary" disabled={!sel.length || pending || !canRun} onClick={() => setShowRun((v) => !v)}>
              선택한 프롬프트 실행
            </button>
            <button className="btn" disabled={off} onClick={() => act("activate")}>수집에 포함</button>
            <button className="btn" disabled={off} onClick={() => act("deactivate")}>수집에서 제외</button>
            <button className="btn" disabled={off} onClick={() => act(set === "core" ? "explore" : "core")}>
              {set === "core" ? "탐색 세트로 이동" : "핵심 세트로 이동"}
            </button>
            <button
              className="btn danger"
              disabled={off}
              onClick={() => act("delete", `${sel.length}개 프롬프트를 삭제할까요? 과거 수집 결과는 남고, '삭제됨' 목록에서 복원할 수 있습니다.`)}
            >
              삭제
            </button>
          </>
        )}
        {msg && <span className="sub">{msg}</span>}
      </div>}

      {showRun && sel.length > 0 && <RunPanel promptIds={sel} canRun={canRun} />}

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              {selectable && <th style={{ width: 28 }}>
                <input type="checkbox" aria-label="전체 선택" checked={all} onChange={() => setSel(all ? [] : rows.map((r) => r.id))} />
              </th>}
              <th>프롬프트</th><th>상품군</th><th>유형</th><th className="num">중요도</th>
              {!deleted && engines.map((e) => <th key={e.code} className="num">{e.label}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={6 + engines.length} className="sub">{deleted ? "삭제된 프롬프트가 없습니다." : "프롬프트가 없습니다. 오른쪽 위 '프롬프트 추가'로 만드세요."}</td></tr>
            )}
            {rows.map((p) => (
              <tr key={p.id} style={p.active || deleted ? undefined : { opacity: 0.55 }}>
                {selectable && <td><input type="checkbox" aria-label="선택" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} /></td>}
                <td style={{ minWidth: 260 }}>
                  <Link href={`/prompts/${p.id}`}>{p.text}</Link>
                  {!p.active && !deleted && <> <span className="badge">수집 제외</span></>}
                </td>
                <td className="sub" style={{ whiteSpace: "nowrap" }}>{p.product_group}</td>
                <td className="sub" style={{ whiteSpace: "nowrap" }}>{p.intent}</td>
                <td className="num">{p.importance.toFixed(1)}</td>
                {!deleted && engines.map((e) => {
                  const v = p.rates?.[e.code];
                  const tone = v === undefined ? "" : v >= 0.67 ? "green" : v > 0 ? "amber" : "red";
                  return (
                    <td key={e.code} className="num">
                      {v === undefined ? <span className="muted">–</span> : <span className={`badge ${tone}`}>{pct(v)}</span>}
                    </td>
                  );
                })}
                <td>{!deleted && canEdit && <Link href={`/prompts/${p.id}/edit`}>수정</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DeletePromptButton({ id }: { id: number }) {
  return (
    <form
      action={deletePrompt}
      onSubmit={(e) => {
        if (!window.confirm("이 프롬프트를 삭제할까요? 과거 수집 결과는 남고, '삭제됨' 목록에서 복원할 수 있습니다.")) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className="btn danger">삭제</button>
    </form>
  );
}
