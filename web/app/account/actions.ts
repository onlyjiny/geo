"use server";

import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import {
  authenticate, checkPassword, endOtherSessions, endSession, getUser, hashPassword, startSession, verifyPassword,
} from "@/lib/auth";
import { sql } from "@/lib/db";
import { safeNext } from "@/lib/next-path";


/**
 * Result of the sign-in forms. On success the client loads `go` as a full page load (not a
 * client-side navigation): the root layout draws a different frame (menu or not) depending on
 * whether someone is signed in, and a client-side navigation would keep the old frame.
 */
export type AuthResult = { error?: string; go?: string } | undefined;

export async function login(_prev: AuthResult, form: FormData): Promise<AuthResult> {
  const id = String(form.get("login") ?? "").trim();
  const pw = String(form.get("password") ?? "");
  if (!id || !pw) return { error: "아이디와 비밀번호를 입력하세요." };
  const r = await authenticate(id, pw);
  if (typeof r === "string") return { error: r };
  await startSession(r.id);
  await audit(r.login, "user.login", {});
  return { go: r.must_change ? "/account/password" : safeNext(form.get("next")) };
}

/** Ends the session; the caller then loads /login as a full page load. */
export async function logout() {
  const u = await getUser();
  await endSession();
  if (u) await audit(u.login, "user.logout", {});
}

export async function changePassword(_prev: AuthResult, form: FormData): Promise<AuthResult> {
  const u = await getUser();
  if (!u) redirect("/login");
  const cur = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const again = String(form.get("confirm") ?? "");
  const db = sql();
  const [row] = await db`select password_hash from users where id = ${u.id}`;
  if (!row || !(await verifyPassword(cur, row.password_hash))) return { error: "현재 비밀번호가 맞지 않습니다." };
  if (next !== again) return { error: "새 비밀번호와 확인이 다릅니다." };
  if (next === cur) return { error: "새 비밀번호는 현재 비밀번호와 달라야 합니다." };
  const bad = checkPassword(next, u.login);
  if (bad) return { error: bad };
  await db`update users set password_hash = ${await hashPassword(next)}, must_change = false, updated_at = now()
           where id = ${u.id}`;
  await endOtherSessions(u.id, true); // sign out other browsers
  await audit(u.login, "user.password.change", {});
  return { go: u.must_change ? "/" : "/account/password?ok=1" };
}
