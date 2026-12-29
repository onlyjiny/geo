import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { cache } from "react";
import { sql } from "./db";
import { TAXONOMY_MIGRATION } from "./taxonomy";
import { can, type Perm, type Role } from "./roles";
import { syncEngines } from "./settings";

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = "geo_session";
const SESSION_DAYS = 7;
const MAX_FAILS = 5;          // failed logins in a row before the account is locked
const LOCK_MINUTES = 10;
/** First super admin, created when the users table is empty. Must be changed at first login. */
const DEFAULT_ADMIN = { login: "admin", password: "admin12#$", name: "슈퍼 어드민" };

export type User = { id: number; login: string; name: string; role: Role; must_change: boolean };

// ---------------------------------------------------------------------------
// Passwords: scrypt with a random salt, stored as "scrypt$<salt b64>$<hash b64>".
// ---------------------------------------------------------------------------
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Password rule shown on every password form. Returns an error message or null. */
export function checkPassword(pw: string, login?: string): string | null {
  if (pw.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (pw.length > 128) return "비밀번호가 너무 깁니다.";
  const kinds = [/[a-zA-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(pw)).length;
  if (kinds < 2) return "영문·숫자·특수문자 중 2가지 이상을 섞어 주세요.";
  if (login && pw.toLowerCase().includes(login.toLowerCase())) return "비밀번호에 아이디를 넣을 수 없습니다.";
  return null;
}

// ---------------------------------------------------------------------------
// Tables are also in db/schema.sql; created here too so a deploy works before the
// next collection runs init-db.
// ---------------------------------------------------------------------------
declare global {
  // eslint-disable-next-line no-var
  var __authReady: Promise<void> | undefined;
}

/**
 * Tables added after the first deploy (same as the end of db/schema.sql), so the site works
 * before the worker's next init-db: the site audit and the readiness columns of run_metrics.
 */
const LATER_TABLES = `
create table if not exists audits (
  id            serial primary key,
  project_id    int not null references projects(id) on delete cascade,
  status        text not null default 'queued' check (status in ('queued','running','done','failed')),
  requested_by  text,
  base_url      text,
  pages         int,
  readiness     numeric,
  technical     numeric,
  structured    numeric,
  site          jsonb,
  error         text,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);
create table if not exists audit_pages (
  audit_id      int not null references audits(id) on delete cascade,
  url           text not null,
  source        text not null,
  weight        numeric not null,
  cited         int not null default 0,
  status        int,
  final_url     text,
  title         text,
  text_chars    int,
  schema_types  text[] not null default '{}',
  checks        jsonb not null,
  error         text,
  primary key (audit_id, url)
);
create table if not exists audit_issues (
  id            serial primary key,
  audit_id      int not null references audits(id) on delete cascade,
  check_id      text not null,
  group_name    text not null,
  severity      text not null check (severity in ('critical','high','medium','low')),
  title         text not null,
  detail        text,
  recommendation text,
  pages         int not null default 0,
  impact        numeric,
  examples      jsonb
);
alter table run_metrics add column if not exists readiness numeric;
alter table run_metrics add column if not exists readiness_audit_id int;`;

/** Built-in engines added after the first deploy (same row as the end of db/schema.sql). */
const LATER_ENGINES = `
insert into engines (code, label, engine, channel, adapter, unit_cost_usd, sort_order, builtin)
select v.code, v.label, v.engine, 'browser', v.code, v.cost, v.sort_order, true
from (values
  ('perplexity_web', 'Perplexity (화면)', 'Perplexity', 0.0055, 39),
  ('copilot_web', 'Microsoft Copilot (화면)', 'Microsoft Copilot', 0.0011, 60),
  ('naver_briefing_web', '네이버 AI 브리핑 (화면)', '네이버 AI 브리핑', 0.0011, 70),
  ('naver_aimode_web', '네이버 AI 모드 (화면)', '네이버 AI 모드', 0.0011, 71)
) as v (code, label, engine, cost, sort_order)
where exists (select 1 from engines)
on conflict (code) do nothing
returning code`;

export function ensureAuth(): Promise<void> {
  if (!globalThis.__authReady) {
    globalThis.__authReady = (async () => {
      const db = sql();
      await db.unsafe(`
        create table if not exists users (
          id            serial primary key,
          login         text not null unique,
          name          text not null,
          role          text not null check (role in ('admin','operator','viewer')),
          password_hash text not null,
          must_change   boolean not null default true,
          active        boolean not null default true,
          failed_count  int not null default 0,
          locked_until  timestamptz,
          last_login_at timestamptz,
          created_by    text,
          created_at    timestamptz not null default now(),
          updated_at    timestamptz
        );
        create table if not exists sessions (
          token_hash  text primary key,
          user_id     int not null references users(id) on delete cascade,
          created_at  timestamptz not null default now(),
          expires_at  timestamptz not null
        );
        create index if not exists sessions_user_idx on sessions (user_id);`);
      await db.unsafe(LATER_TABLES);
      await db.unsafe(TAXONOMY_MIGRATION); // prompt classes v0.11 (only touches old values)
      const added = await db.unsafe(LATER_ENGINES);
      const [{ has }] = await db`
        select exists (select 1 from information_schema.columns
          where table_schema = current_schema() and table_name = 'engines' and column_name = 'provider') as has`;
      if (!has) await db.unsafe("alter table engines add column if not exists provider text"); // per-engine web-screen provider
      if (added.length || !has) await syncEngines(); // set 수집 가능 / 키 필요 and the provider's prices
      const [{ n }] = await db`select count(*)::int as n from users`;
      if (n === 0) {
        const hash = await hashPassword(DEFAULT_ADMIN.password);
        await db`insert into users (login, name, role, password_hash, must_change, created_by)
                 values (${DEFAULT_ADMIN.login}, ${DEFAULT_ADMIN.name}, 'admin', ${hash}, true, 'system')
                 on conflict (login) do nothing`;
        await db`insert into audit_log (actor, action, detail) values ('system', 'user.bootstrap', ${db.json({ login: DEFAULT_ADMIN.login })})`;
      }
    })().catch((e) => {
      globalThis.__authReady = undefined; // retry on the next request
      throw e;
    });
  }
  return globalThis.__authReady;
}

// ---------------------------------------------------------------------------
// Sessions: random token in an httpOnly cookie, only its SHA-256 kept in the database.
// ---------------------------------------------------------------------------
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** User behind a session token, or null. Used by the proxy and by getUser(). */
export async function userForToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  await ensureAuth();
  const [u] = await sql()`
    select u.id, u.login, u.name, u.role, u.must_change
    from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${digest(token)} and s.expires_at > now() and u.active`;
  return (u as User | undefined) ?? null;
}

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const db = sql();
  await db`delete from sessions where expires_at < now()`;
  await db`insert into sessions (token_hash, user_id, expires_at)
           values (${digest(token)}, ${userId}, now() + ${`${SESSION_DAYS} days`}::interval)`;
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await sql()`delete from sessions where token_hash = ${digest(token)}`;
  jar.delete(SESSION_COOKIE);
}

/** Drop every session of a user except (optionally) the current one. */
export async function endOtherSessions(userId: number, keepCurrent: boolean) {
  const token = keepCurrent ? (await cookies()).get(SESSION_COOKIE)?.value : undefined;
  await sql()`delete from sessions where user_id = ${userId}
              and token_hash <> ${token ? digest(token) : ""}`;
}

/** Check a login. Counts failures and locks the account for a while after too many. */
export async function authenticate(login: string, password: string): Promise<User | string> {
  await ensureAuth();
  const db = sql();
  const [u] = await db`select * from users where login = ${login}`;
  const generic = "아이디 또는 비밀번호가 맞지 않습니다.";
  if (!u) {
    await verifyPassword(password, "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "=="); // same timing
    return generic;
  }
  if (!u.active) return "사용이 중지된 계정입니다. 슈퍼 어드민에게 문의하세요.";
  if (u.locked_until && new Date(u.locked_until) > new Date()) {
    return `로그인 실패가 ${MAX_FAILS}회 이어져 잠시 잠겼습니다. ${LOCK_MINUTES}분 뒤 다시 시도하거나 슈퍼 어드민에게 비밀번호 초기화를 요청하세요.`;
  }
  if (!(await verifyPassword(password, u.password_hash))) {
    const fails = u.failed_count + 1;
    await db`update users set failed_count = ${fails >= MAX_FAILS ? 0 : fails},
             locked_until = ${fails >= MAX_FAILS ? db`now() + ${`${LOCK_MINUTES} minutes`}::interval` : null}
             where id = ${u.id}`;
    if (fails >= MAX_FAILS) await db`insert into audit_log (actor, action, detail) values (${login}, 'user.locked', ${db.json({})})`;
    return generic;
  }
  await db`update users set failed_count = 0, locked_until = null, last_login_at = now() where id = ${u.id}`;
  return { id: u.id, login: u.login, name: u.name, role: u.role, must_change: u.must_change };
}

// ---------------------------------------------------------------------------
// Request helpers for pages, server actions and route handlers.
// ---------------------------------------------------------------------------

/** Signed-in user for this request (null on the login page). */
export const getUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return userForToken(token);
});

/** Login id for audit records. */
export async function currentUser(): Promise<string> {
  return (await getUser())?.login ?? "anonymous";
}

export class Forbidden extends Error {}

/** Throws unless the signed-in user has the permission. Returns the login id (audit actor). */
export async function requirePerm(perm: Perm): Promise<string> {
  const u = await getUser();
  if (!u) throw new Forbidden("로그인이 필요합니다.");
  if (u.must_change) throw new Forbidden("비밀번호를 먼저 변경하세요.");
  if (!can(u.role, perm)) throw new Forbidden("이 작업을 할 권한이 없습니다.");
  return u.login;
}

/** For route handlers: the user if permitted, otherwise a ready error body and status. */
export async function checkPerm(perm: Perm): Promise<{ login: string } | { error: string; status: number }> {
  try {
    return { login: await requirePerm(perm) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "권한이 없습니다.", status: (await getUser()) ? 403 : 401 };
  }
}

/** Whether the signed-in user has the permission (for showing or disabling controls). */
export async function allowed(perm: Perm): Promise<boolean> {
  const u = await getUser();
  return Boolean(u && !u.must_change && can(u.role, perm));
}
