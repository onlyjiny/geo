"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { checkPassword, getUser, hashPassword, requirePerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ROLES, type Role } from "@/lib/roles";

const LOGIN_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const isRole = (v: unknown): v is Role => ROLES.some((r) => r.value === v);

async function guard(): Promise<string | { error: string }> {
  try {
    return await requirePerm("users.manage");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "권한이 없습니다." };
  }
}

/** Super admin creates an account with a temporary password; the user changes it at first login. */
export async function createUser(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  const by = await guard();
  if (typeof by !== "string") return by.error;
  const login = String(form.get("login") ?? "").trim();
  const name = String(form.get("name") ?? "").trim();
  const role = form.get("role");
  const pw = String(form.get("password") ?? "");
  if (!LOGIN_RE.test(login)) return "아이디는 영문·숫자·. _ - 로 3–32자입니다.";
  if (!name) return "이름을 입력하세요.";
  if (!isRole(role)) return "권한을 고르세요.";
  const bad = checkPassword(pw, login);
  if (bad) return bad;
  const db = sql();
  const [dup] = await db`select 1 from users where lower(login) = lower(${login})`;
  if (dup) return `'${login}' 아이디가 이미 있습니다.`;
  const [row] = await db`insert into users (login, name, role, password_hash, must_change, created_by)
                         values (${login}, ${name}, ${role}, ${await hashPassword(pw)}, true, ${by}) returning id`;
  await audit(by, "user.create", { id: row.id, login, role });
  revalidatePath("/settings/users");
  redirect("/settings/users?saved=1");
}

/** Change name, role or active. Keeps at least one active super admin; you cannot lock yourself out. */
export async function updateUser(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  const by = await guard();
  if (typeof by !== "string") return by.error;
  const id = Number(form.get("id"));
  const name = String(form.get("name") ?? "").trim();
  const role = form.get("role");
  const active = form.get("active") === "on";
  if (!name) return "이름을 입력하세요.";
  if (!isRole(role)) return "권한을 고르세요.";
  const db = sql();
  const [u] = await db`select * from users where id = ${id}`;
  if (!u) return "사용자를 찾을 수 없습니다.";
  const me = await getUser();
  if (me?.id === id && (role !== u.role || !active)) return "본인의 권한이나 사용 여부는 바꿀 수 없습니다.";
  if (u.role === "admin" && u.active && (role !== "admin" || !active)) {
    const [{ n }] = await db`select count(*)::int as n from users where role = 'admin' and active and id <> ${id}`;
    if (n === 0) return "사용 중인 슈퍼 어드민이 최소 1명은 있어야 합니다.";
  }
  await db`update users set name = ${name}, role = ${role}, active = ${active}, updated_at = now() where id = ${id}`;
  if (!active) await db`delete from sessions where user_id = ${id}`; // signs them out now
  const changed = { ...(u.name !== name && { name }), ...(u.role !== role && { role }), ...(u.active !== active && { active }) };
  await audit(by, "user.update", { id, login: u.login, ...changed });
  revalidatePath("/settings/users");
  redirect("/settings/users?saved=1");
}

/** Set a new temporary password (also unlocks). The user must change it at next login. */
export async function resetPassword(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  const by = await guard();
  if (typeof by !== "string") return by.error;
  const id = Number(form.get("id"));
  const pw = String(form.get("password") ?? "");
  const db = sql();
  const [u] = await db`select login from users where id = ${id}`;
  if (!u) return "사용자를 찾을 수 없습니다.";
  const bad = checkPassword(pw, u.login);
  if (bad) return bad;
  await db`update users set password_hash = ${await hashPassword(pw)}, must_change = true, failed_count = 0,
           locked_until = null, updated_at = now() where id = ${id}`;
  await db`delete from sessions where user_id = ${id}`;
  await audit(by, "user.password.reset", { id, login: u.login });
  redirect(`/settings/users?saved=${encodeURIComponent(`${u.login} 비밀번호를 초기화했습니다`)}`);
}
