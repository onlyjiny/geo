"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, requirePerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { BRAND_INTENT, brandTerms, DEFAULT_GROUP, DEFAULT_INTENT, GROUP_VALUES, INTENT_VALUES, namesBrand } from "@/lib/taxonomy";

const PROJECT_ID = 1;
const MAX_LEN = 300;

async function audit(actor: string, action: string, detail: object) {
  await sql()`insert into audit_log (actor, action, detail) values (${actor}, ${action}, ${sql().json(detail as never)})`;
}

type Fields = { text: string; product_group: string; intent: string; importance: number; set_type: "core" | "explore"; active: boolean };

/** Own-brand spellings; a prompt that uses one is a brand question whatever type was picked. */
async function ownTerms() {
  const [b] = await sql()`select name, name_en, aliases, variants from brands where project_id = ${PROJECT_ID} and is_own limit 1`;
  return b ? brandTerms(b as never) : [];
}

async function read(form: FormData, keep?: { product_group: string; intent: string }): Promise<Fields | string> {
  const text = String(form.get("text") ?? "").replace(/\s+/g, " ").trim();
  const product_group = String(form.get("product_group") ?? "").trim() || DEFAULT_GROUP;
  let intent = String(form.get("intent") ?? "").trim() || DEFAULT_INTENT;
  // Only the listed values, except an unchanged old value on an existing prompt.
  if (!GROUP_VALUES.includes(product_group) && product_group !== keep?.product_group) return "상품군을 목록에서 고르세요.";
  if (!INTENT_VALUES.includes(intent) && intent !== keep?.intent) return "질문 유형을 목록에서 고르세요.";
  if (text && namesBrand(text, await ownTerms())) intent = BRAND_INTENT;
  else if (intent === BRAND_INTENT) return `'${BRAND_INTENT}'는 자사 이름(또는 별칭)이 들어간 문장에만 쓸 수 있습니다. 다른 유형을 고르세요.`;
  const importance = Number(form.get("importance") ?? 1);
  const set_type = form.get("set_type") === "explore" ? "explore" : "core";
  const active = form.get("active") === "on";
  if (!text) return "프롬프트 문장을 입력하세요.";
  if (text.length > MAX_LEN) return `프롬프트는 ${MAX_LEN}자 이내로 입력하세요.`;
  if (!(importance >= 0.1 && importance <= 3)) return "중요도는 0.1–3 사이 숫자입니다.";
  return { text, product_group, intent, importance, set_type, active };
}

function back(path: string, msg: string): never {
  revalidatePath("/prompts", "layout");
  revalidatePath("/");
  redirect(`${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}`);
}

export async function createPrompt(form: FormData) {
  await requirePerm("prompts.edit");
  const f = await read(form);
  if (typeof f === "string") back("/prompts/new", f);
  const by = await currentUser();
  const [dup] = await sql()`select id, deleted_at from prompts where project_id = ${PROJECT_ID} and text = ${f.text}`;
  let id: number;
  if (dup && !dup.deleted_at) back("/prompts/new", "같은 문장의 프롬프트가 이미 있습니다.");
  if (dup) {
    // Re-adding a deleted prompt brings the old row (and its history) back.
    await sql()`update prompts set product_group = ${f.product_group}, intent = ${f.intent}, importance = ${f.importance},
                set_type = ${f.set_type}, active = ${f.active}, deleted_at = null, updated_at = now() where id = ${dup.id}`;
    id = dup.id;
  } else {
    const [row] = await sql()`
      insert into prompts (project_id, text, product_group, intent, importance, set_type, active)
      values (${PROJECT_ID}, ${f.text}, ${f.product_group}, ${f.intent}, ${f.importance}, ${f.set_type}, ${f.active})
      returning id`;
    id = row.id;
  }
  await audit(by, "prompt.create", { id, text: f.text, set: f.set_type });
  back(`/prompts/${id}`, f.intent === BRAND_INTENT && form.get("intent") !== BRAND_INTENT
    ? `프롬프트를 추가했습니다. 자사 이름이 들어 있어 유형을 '${BRAND_INTENT}'로 저장했습니다.` : "프롬프트를 추가했습니다.");
}

export async function updatePrompt(form: FormData) {
  await requirePerm("prompts.edit");
  const id = Number(form.get("id"));
  const [before] = await sql()`select text, product_group, intent, importance::float as importance, set_type, active from prompts where id = ${id}`;
  if (!before) back("/prompts", "프롬프트를 찾을 수 없습니다.");
  const f = await read(form, before as never);
  if (typeof f === "string") back(`/prompts/${id}/edit`, f);
  const by = await currentUser();
  const [dup] = await sql()`select id from prompts where project_id = ${PROJECT_ID} and text = ${f.text} and id <> ${id}`;
  if (dup) back(`/prompts/${id}/edit`, "같은 문장의 다른 프롬프트가 이미 있습니다 (삭제된 것 포함).");
  await sql()`update prompts set text = ${f.text}, product_group = ${f.product_group}, intent = ${f.intent},
              importance = ${f.importance}, set_type = ${f.set_type}, active = ${f.active}, updated_at = now()
              where id = ${id}`;
  const changed = (Object.keys(f) as (keyof Fields)[]).filter((k) => String(before[k]) !== String(f[k]));
  await audit(by, "prompt.update", { id, changed });
  back(`/prompts/${id}`, f.intent === BRAND_INTENT && form.get("intent") !== BRAND_INTENT
    ? `저장했습니다. 자사 이름이 들어 있어 유형을 '${BRAND_INTENT}'로 바꿨습니다.` : "저장했습니다.");
}

function ids(list: unknown): number[] {
  return (Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

/** Bulk actions from the prompt list. Delete keeps the row (past responses point to it) and hides it. */
export async function bulkPrompts(action: "activate" | "deactivate" | "core" | "explore" | "delete" | "restore", list: number[]) {
  await requirePerm("prompts.edit");
  const target = ids(list);
  if (target.length === 0) return { error: "선택한 프롬프트가 없습니다." };
  const by = await currentUser();
  const db = sql();
  switch (action) {
    case "activate": await db`update prompts set active = true, updated_at = now() where id = any(${target}) and deleted_at is null`; break;
    case "deactivate": await db`update prompts set active = false, updated_at = now() where id = any(${target})`; break;
    case "core":
    case "explore": await db`update prompts set set_type = ${action}, updated_at = now() where id = any(${target})`; break;
    case "delete": await db`update prompts set deleted_at = now(), active = false, updated_at = now() where id = any(${target})`; break;
    case "restore": await db`update prompts set deleted_at = null, updated_at = now() where id = any(${target})`; break;
    default: return { error: "알 수 없는 작업입니다." };
  }
  await audit(by, `prompt.${action}`, { ids: target });
  revalidatePath("/prompts", "layout");
  revalidatePath("/");
  return { ok: target.length };
}

export async function deletePrompt(form: FormData) {
  await requirePerm("prompts.edit");
  const id = Number(form.get("id"));
  await bulkPrompts("delete", [id]);
  back("/prompts?set=deleted", "삭제했습니다. 이 목록에서 복원할 수 있습니다.");
}
