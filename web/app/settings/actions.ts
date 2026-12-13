"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { canEncrypt, isKnown, isSecret, remove, save, syncEngines, PLAIN_DEFS } from "@/lib/settings";

async function audit(actor: string, action: string, detail: object) {
  await sql()`insert into audit_log (actor, action, detail) values (${actor}, ${action}, ${sql().json(detail as never)})`;
}

function done(msg: string): never {
  revalidatePath("/", "layout");
  redirect(`/settings?msg=${encodeURIComponent(msg)}`);
}

/** Save one API key. The value never goes back to the browser; only a masked hint is shown. */
export async function saveSecret(form: FormData) {
  const key = String(form.get("key") ?? "");
  const value = String(form.get("value") ?? "").trim();
  if (!isKnown(key) || !isSecret(key)) done("알 수 없는 항목입니다.");
  if (!value) done("값을 입력하세요.");
  if (!canEncrypt()) done("서버에 SETTINGS_SECRET이 없어 키를 저장할 수 없습니다.");
  const by = await currentUser();
  await save(key, value, by);
  await syncEngines();
  await audit(by, "settings.secret.save", { key }); // the value is never logged
  done(`${key} 저장됨`);
}

export async function clearSetting(form: FormData) {
  const key = String(form.get("key") ?? "");
  if (!isKnown(key)) done("알 수 없는 항목입니다.");
  const by = await currentUser();
  await remove(key);
  await syncEngines();
  await audit(by, "settings.clear", { key });
  done(`${key} 삭제됨`);
}

/** Save the non-secret settings form (mode, samples, budget, models, disabled engines). */
export async function savePlain(form: FormData) {
  const by = await currentUser();
  const changed: string[] = [];
  const values: Record<string, string> = {};
  for (const d of PLAIN_DEFS) {
    if (d.key === "DISABLED_ENGINES") {
      values[d.key] = form.getAll("disabled").map(String).join(",");
      continue;
    }
    if (!form.has(d.key)) continue;
    values[d.key] = String(form.get(d.key) ?? "").trim();
  }
  const samples = Number(values.SAMPLES);
  if (values.SAMPLES !== undefined && !(samples >= 1 && samples <= 5)) done("반복 횟수는 1–5 사이여야 합니다.");
  const budget = Number(values.MONTHLY_BUDGET_USD);
  if (values.MONTHLY_BUDGET_USD !== undefined && !(budget >= 0)) done("월 한도는 0 이상 숫자여야 합니다.");
  if (values.GITHUB_REPO && !/^[\w.-]+\/[\w.-]+$/.test(values.GITHUB_REPO)) done("GitHub 저장소는 owner/name 형식입니다.");

  for (const [k, v] of Object.entries(values)) {
    await save(k, v, by);
    changed.push(k);
  }
  const on = await syncEngines();
  await audit(by, "settings.save", { keys: changed, mock: values.MOCK_MODE, engines_on: on.length });
  done("설정 저장됨");
}
