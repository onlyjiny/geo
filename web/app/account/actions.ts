"use server";

import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import {
  authenticate, checkPassword, endOtherSessions, endSession, getUser, hashPassword, startSession, verifyPassword,
} from "@/lib/auth";
import { sql } from "@/lib/db";

/** Only same-site paths are followed after login. */
const safeNext = (v: unknown) => {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/";
};

export async function login(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  const id = String(form.get("login") ?? "").trim();
  const pw = String(form.get("password") ?? "");
  if (!id || !pw) return "아이디와 비밀번호를 입력하세요.";
  const r = await authenticate(id, pw);
  if (typeof r === "string") return r;
  await startSession(r.id);
  await audit(r.login, "user.login", {});
  redirect(r.must_change ? "/account/password" : safeNext(form.get("next")));
}

export async function logout() {
  const u = await getUser();
  await endSession();
  if (u) await audit(u.login, "user.logout", {});
  redirect("/login");
}

export async function changePassword(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  const u = await getUser();
  if (!u) redirect("/login");
  const cur = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const again = String(form.get("confirm") ?? "");
  const db = sql();
  const [row] = await db`select password_hash from users where id = ${u.id}`;
  if (!row || !(await verifyPassword(cur, row.password_hash))) return "현재 비밀번호가 맞지 않습니다.";
  if (next !== again) return "새 비밀번호와 확인이 다릅니다.";
  if (next === cur) return "새 비밀번호는 현재 비밀번호와 달라야 합니다.";
  const bad = checkPassword(next, u.login);
  if (bad) return bad;
  await db`update users set password_hash = ${await hashPassword(next)}, must_change = false, updated_at = now()
           where id = ${u.id}`;
  await endOtherSessions(u.id, true); // sign out other browsers
  await audit(u.login, "user.password.change", {});
  redirect(u.must_change ? "/" : "/account/password?ok=1");
}
