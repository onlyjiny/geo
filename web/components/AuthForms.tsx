"use client";

import { useActionState } from "react";
import { changePassword, login } from "@/app/account/actions";

export function LoginForm({ next }: { next?: string }) {
  const [error, action, pending] = useActionState(login, undefined);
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
      <button className="btn primary" disabled={pending}>{pending ? "확인 중…" : "로그인"}</button>
    </form>
  );
}

export function PasswordForm() {
  const [error, action, pending] = useActionState(changePassword, undefined);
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
      <div><button className="btn primary" disabled={pending}>{pending ? "변경 중…" : "비밀번호 변경"}</button></div>
    </form>
  );
}
