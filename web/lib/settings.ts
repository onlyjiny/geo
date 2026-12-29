// Settings edited on the admin site (app_settings table). A saved value overrides the
// environment variable of the same name, in this app and in the worker.
// Secrets are AES-256-GCM encrypted with key = sha256(SETTINGS_SECRET), stored as
// "v1:" + base64(iv[12] | ciphertext | tag[16]) — same format as worker/geo_worker/settings.py.
import "./env";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { sql } from "./db";
import { DEFAULT_PROVIDER, routeOf } from "./engines";

export type Def = { key: string; label: string; secret: boolean; help?: string; placeholder?: string };

export const SECRET_DEFS: Def[] = [
  { key: "ANTHROPIC_API_KEY", label: "Anthropic (Claude)", secret: true, help: "Claude 엔진 수집 + 응답 분석(감성·규제 위험)", placeholder: "sk-ant-..." },
  { key: "OPENAI_API_KEY", label: "OpenAI (ChatGPT API)", secret: true, help: "ChatGPT API 엔진", placeholder: "sk-..." },
  { key: "GEMINI_API_KEY", label: "Google Gemini", secret: true, help: "Gemini API 엔진", placeholder: "AIza..." },
  { key: "PERPLEXITY_API_KEY", label: "Perplexity", secret: true, help: "Perplexity API 엔진", placeholder: "pplx-..." },
  // Web-screen provider keys, one set per provider (see PROVIDERS in engines.ts)
  { key: "HONEYB_API_KEY", label: "Honeyb 플랫폼 키", secret: true, placeholder: "hb_live_..." },
  { key: "DATAFORSEO_LOGIN", label: "DataForSEO API 로그인", secret: true },
  { key: "DATAFORSEO_PASSWORD", label: "DataForSEO API 비밀번호", secret: true },
  { key: "SCRAPERAPI_KEY", label: "ScraperAPI 키", secret: true },
  { key: "GITHUB_TOKEN", label: "GitHub 토큰", secret: true, help: "배포 환경에서 '지금 실행'이 GitHub Actions 수집을 시작할 때 사용 (이 저장소만, Actions: Read and write)", placeholder: "github_pat_..." },
];

export const PLAIN_DEFS: Def[] = [
  { key: "MOCK_MODE", label: "수집 모드", secret: false },
  { key: "WEB_PROVIDER", label: "기본 화면 수집 업체", secret: false },
  { key: "SAMPLES", label: "반복 샘플 수", secret: false, help: "같은 질문을 엔진마다 몇 번 물을지 (1–5). 엔진별로 따로 정할 수도 있습니다" },
  { key: "CONCURRENCY", label: "동시 실행", secret: false, help: "한 번에 보내는 요청 수 (1–8)" },
  { key: "RETRIES", label: "실패 시 재시도", secret: false, help: "실패한 요청을 다시 시도하는 횟수 (0–3, 5초·15초·45초 간격)" },
  { key: "MONTHLY_BUDGET_USD", label: "월 사용 한도 (USD)", secret: false, help: "예상 비용이 한도를 넘으면 수동 실행을 막습니다" },
  { key: "DISABLED_ENGINES", label: "끈 엔진", secret: false },
  { key: "ANALYSIS_MODEL", label: "분석 모델", secret: false, help: "응답 분석에 쓰는 Claude 모델" },
  { key: "CLAUDE_ENGINE_MODEL", label: "Claude 엔진 모델", secret: false },
  { key: "OPENAI_MODEL", label: "ChatGPT API 모델", secret: false },
  { key: "GEMINI_MODEL", label: "Gemini API 모델", secret: false },
  { key: "PERPLEXITY_MODEL", label: "Perplexity 모델", secret: false },
  { key: "GITHUB_REPO", label: "GitHub 저장소", secret: false, help: "owner/name" },
];

export const DEFAULTS: Record<string, string> = {
  MOCK_MODE: "0",
  WEB_PROVIDER: DEFAULT_PROVIDER,
  SAMPLES: "3",
  CONCURRENCY: "4",
  RETRIES: "2",
  MONTHLY_BUDGET_USD: "100",
  DISABLED_ENGINES: "",
  ANALYSIS_MODEL: "claude-opus-5-5",
  CLAUDE_ENGINE_MODEL: "claude-opus-5-5",
  OPENAI_MODEL: "gpt-5-mini",
  GEMINI_MODEL: "gemini-2.5-flash",
  PERPLEXITY_MODEL: "sonar",
  GITHUB_REPO: "onlyjiny/geo",
};

const ALL = new Map([...SECRET_DEFS, ...PLAIN_DEFS].map((d) => [d.key, d]));
export const isKnown = (key: string) => ALL.has(key);
export const isSecret = (key: string) => ALL.get(key)?.secret ?? false;

export const canEncrypt = () => Boolean(process.env.SETTINGS_SECRET);

function key(): Buffer {
  const s = process.env.SETTINGS_SECRET;
  if (!s) throw new Error("SETTINGS_SECRET is not set");
  return createHash("sha256").update(s).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, ct, c.getAuthTag()]).toString("base64");
}

export function decrypt(stored: string): string {
  if (!stored.startsWith("v1:")) throw new Error("unknown secret format");
  const raw = Buffer.from(stored.slice(3), "base64");
  const d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString("utf8");
}

type Row = { key: string; value: string; secret: boolean; updated_by: string | null; updated_at: Date };

async function rows(): Promise<Map<string, Row>> {
  try {
    const r = await sql()<Row[]>`select key, value, secret, updated_by, updated_at from app_settings`;
    return new Map(r.map((x) => [x.key, x]));
  } catch (e) {
    // Table missing until `geo-worker init-db` has run on this database: fall back to env vars.
    if ((e as { code?: string }).code === "42P01") return new Map();
    throw e;
  }
}

/** Server-side only: effective plaintext values (saved setting > environment > default). */
export async function effective(): Promise<Record<string, string>> {
  const saved = await rows();
  const out: Record<string, string> = {};
  for (const k of ALL.keys()) {
    const row = saved.get(k);
    let v: string | undefined;
    if (row) {
      try { v = row.secret ? decrypt(row.value) : row.value; } catch { v = undefined; }
    }
    out[k] = v ?? process.env[k] ?? DEFAULTS[k] ?? "";
  }
  return out;
}

export type View = {
  key: string;
  source: "saved" | "env" | "none";
  masked?: string;        // secrets: "••••abcd"
  value?: string;         // plain settings only
  updatedBy?: string | null;
  updatedAt?: Date;
  broken?: boolean;       // saved but cannot be decrypted (SETTINGS_SECRET changed)
};

/** Safe for rendering: secrets are only ever shown masked. */
export async function views(): Promise<Record<string, View>> {
  const saved = await rows();
  const out: Record<string, View> = {};
  for (const [k, def] of ALL) {
    const row = saved.get(k);
    if (row) {
      let plain: string | undefined;
      let broken = false;
      try { plain = row.secret ? decrypt(row.value) : row.value; } catch { broken = true; }
      out[k] = {
        key: k, source: "saved", updatedBy: row.updated_by, updatedAt: row.updated_at, broken,
        ...(def.secret ? { masked: plain ? mask(plain) : undefined } : { value: plain }),
      };
    } else if (process.env[k]) {
      out[k] = { key: k, source: "env", ...(def.secret ? { masked: mask(process.env[k]!) } : { value: process.env[k] }) };
    } else {
      out[k] = { key: k, source: "none", ...(def.secret ? {} : { value: DEFAULTS[k] }) };
    }
  }
  return out;
}

function mask(v: string) {
  return v.length <= 8 ? "••••" : "••••" + v.slice(-4);
}

export async function save(k: string, value: string, by: string) {
  const secret = isSecret(k);
  const stored = secret ? encrypt(value) : value;
  await sql()`
    insert into app_settings (key, value, secret, updated_by, updated_at)
    values (${k}, ${stored}, ${secret}, ${by}, now())
    on conflict (key) do update set value = excluded.value, secret = excluded.secret,
      updated_by = excluded.updated_by, updated_at = now()`;
}

export async function remove(k: string) {
  await sql()`delete from app_settings where key = ${k}`;
}

type EngineRow = { code: string; adapter: string | null; provider: string | null; active: boolean };

/** Mirrors worker engines.available(): turned on, collectable with the chosen provider, credentials present (or mock mode). */
export function engineReady(e: EngineRow, s: Record<string, string>): boolean {
  const off = s.DISABLED_ENGINES.split(",").map((x) => x.trim()).filter(Boolean);
  const route = routeOf({ adapter: e.adapter ?? e.code, provider: e.provider }, s.WEB_PROVIDER);
  if (!e.active || off.includes(e.code) || !route) return false;
  return s.MOCK_MODE === "1" || route.keys.every((k) => Boolean(s[k]));
}

/** Recompute engines.enabled, and web-screen prices, after keys, provider, mode or engine changes. */
export async function syncEngines() {
  const s = await effective();
  const db = sql();
  const rows = await db<EngineRow[]>`select code, adapter, provider, active from engines`;
  const on = rows.filter((e) => engineReady(e, s)).map((e) => e.code);
  await db`update engines set enabled = (code = any(${on}))`;
  for (const e of rows) {
    const cost = routeOf({ adapter: e.adapter ?? e.code, provider: e.provider }, s.WEB_PROVIDER)?.cost;
    if (cost !== undefined) await db`update engines set unit_cost_usd = ${cost} where code = ${e.code} and unit_cost_usd <> ${cost}`;
  }
  return on;
}
