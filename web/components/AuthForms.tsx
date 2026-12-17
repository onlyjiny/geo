"use client";

import { useActionState, useEffect, useState } from "react";
import { changePassword, login, logout, type AuthResult } from "@/app/account/actions";

/** Full page load after signing in or out, so the root layout redraws its frame. */
function useGo(state: AuthResult) {
  useEffect(() => {
    if (state?.go) window.location.replace(state.go);
  }, [state]);
  return Boolean(state?.go);
}

/** Full page load to `to` (used when an already signed-in user lands on the login page). */
export function GoTo({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return <div className="sub">이동 중…</div>;
}

export function LogoutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await logout();
        window.location.replace("/login");
      }}
    >
      로그아웃
    </button>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  const going = useGo(state);
  const error = state?.error;
  // Reached by a client-side redirect (session expired while browsing): the signed-in frame
  // with the menu is still on screen, so reload to draw the sign-in frame.
  useEffect(() => {
    if (document.querySelector(".sidebar")) window.location.reload();
  }, []);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="field">
        <span>아이디</span>
        <input name="login" autoComplete="username" required autoFocus />
      </label>
      <label className="field">
        <span>비밀번호</span>
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error && <div className="notice error" role="alert">{error}</div>}
      <button className="btn primary" disabled={pending || going}>{pending || going ? "로그인 중…" : "로그인"}</button>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  const going = useGo(state);
  const error = state?.error;
  return (
    <form action={action} className="stack" style={{ maxWidth: 420 }}>
      <label className="field">
        <span>현재 비밀번호</span>
        <input name="current" type="password" autoComplete="current-password" required />
      </label>
      <label className="field">
        <span>새 비밀번호</span>
        <input name="next" type="password" autoComplete="new-password" required minLength={8} />
        <small className="muted">8자 이상, 영문·숫자·특수문자 중 2가지 이상</small>
      </label>
      <label className="field">
        <span>새 비밀번호 확인</span>
        <input name="confirm" type="password" autoComplete="new-password" required minLength={8} />
      </label>
      {error && <div className="notice error" role="alert">{error}</div>}
      <div><button className="btn primary" disabled={pending || going}>{pending || going ? "변경 중…" : "비밀번호 변경"}</button></div>
    </form>
  );
}
