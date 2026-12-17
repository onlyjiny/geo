"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createUser, resetPassword, updateUser } from "@/app/settings/users/actions";
import { ROLES } from "@/lib/roles";

type U = { id: number; login: string; name: string; role: string; active: boolean };

function RolePicker({ value, disabled }: { value?: string; disabled?: boolean }) {
  return (
    <>
    <fieldset className="field" disabled={disabled}>
      <legend>권한</legend>
      {ROLES.map((r) => (
        <label key={r.value} className="row" style={{ gap: 8, alignItems: "baseline" }}>
          <input type="radio" name="role" value={r.value} defaultChecked={(value ?? "viewer") === r.value} required />
          <span><b>{r.label}</b> <span className="muted">— {r.desc}</span></span>
        </label>
      ))}
    </fieldset>
    {disabled && <input type="hidden" name="role" value={value} />}
    </>
  );
}

const PW_HINT = "8자 이상, 영문·숫자·특수문자 중 2가지 이상. 사용자는 첫 로그인 때 새 비밀번호로 바꿔야 합니다.";

export function NewUserForm() {
  const [error, action, pending] = useActionState(createUser, undefined);
  return (
    <form action={action} className="card stack" style={{ maxWidth: 560 }}>
      <label className="field"><span>아이디</span><input name="login" required pattern="[a-zA-Z0-9._\-]{3,32}" autoComplete="off" /></label>
      <label className="field"><span>이름</span><input name="name" required /></label>
      <RolePicker />
      <label className="field">
        <span>임시 비밀번호</span>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" />
        <small className="muted">{PW_HINT}</small>
      </label>
      {error && <div className="notice error" role="alert">{error}</div>}
      <div className="row">
        <button className="btn primary" disabled={pending}>사용자 만들기</button>
        <Link href="/settings/users" className="btn">취소</Link>
      </div>
    </form>
  );
}

export function EditUserForm({ user, self }: { user: U; self: boolean }) {
  const [error, action, pending] = useActionState(updateUser, undefined);
  return (
    <form action={action} className="card stack" style={{ maxWidth: 560 }}>
      <h2>계정 정보</h2>
      <input type="hidden" name="id" value={user.id} />
      <label className="field"><span>아이디</span><input value={user.login} disabled /></label>
      <label className="field"><span>이름</span><input name="name" defaultValue={user.name} required /></label>
      <RolePicker value={user.role} disabled={self} />
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" name="active" defaultChecked={user.active} disabled={self} />
        {self && <input type="hidden" name="active" value="on" />}
        <span>사용 중 <span className="muted">(끄면 바로 로그아웃되고 로그인할 수 없습니다)</span></span>
      </label>
      {self && <div className="readonly-note">본인 계정의 권한과 사용 여부는 바꿀 수 없습니다.</div>}
      {error && <div className="notice error" role="alert">{error}</div>}
      <div className="row">
        <button className="btn primary" disabled={pending}>저장</button>
        <Link href="/settings/users" className="btn">목록</Link>
      </div>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: number }) {
  const [error, action, pending] = useActionState(resetPassword, undefined);
  return (
    <form action={action} className="card stack" style={{ maxWidth: 560 }}>
      <h2>비밀번호 초기화</h2>
      <div className="sub">새 임시 비밀번호를 정해 사용자에게 따로 전달하세요. 로그인 잠금도 풀리고, 지금 로그인된 곳은 모두 로그아웃됩니다.</div>
      <input type="hidden" name="id" value={id} />
      <label className="field">
        <span>새 임시 비밀번호</span>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" />
        <small className="muted">{PW_HINT}</small>
      </label>
      {error && <div className="notice error" role="alert">{error}</div>}
      <div><button className="btn" disabled={pending}>초기화</button></div>
    </form>
  );
}
