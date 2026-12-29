"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { currentUser, requirePerm } from "@/lib/auth";
import { providerOf, PROVIDERS } from "@/lib/engines";
import { canEncrypt, isKnown, isSecret, remove, save, syncEngines, PLAIN_DEFS } from "@/lib/settings";

function done(back: string, msg: string): never {
  revalidatePath("/", "layout");
  redirect(`${back}?msg=${encodeURIComponent(msg)}`);
}

const backOf = (form: FormData) => {
  const b = String(form.get("_back") ?? "");
  return b.startsWith("/settings") ? b : "/settings/keys";
};

/** Save one API key. The value never goes back to the browser; only a masked hint is shown. */
export async function saveSecret(form: FormData) {
  await requirePerm("system.edit");
  const back = backOf(form);
  const key = String(form.get("key") ?? "");
  const value = String(form.get("value") ?? "").trim();
  if (!isKnown(key) || !isSecret(key)) done(back, "알 수 없는 항목입니다.");
  if (!value) done(back, "값을 입력하세요.");
  if (!canEncrypt()) done(back, "서버에 SETTINGS_SECRET이 없어 키를 저장할 수 없습니다.");
  const by = await currentUser();
  await save(key, value, by);
  await syncEngines();
  await audit(by, "settings.secret.save", { key }); // the value is never logged
  done(back, `${key} 저장됨`);
}

export async function clearSetting(form: FormData) {
  await requirePerm("system.edit");
  const back = backOf(form);
  const key = String(form.get("key") ?? "");
  if (!isKnown(key)) done(back, "알 수 없는 항목입니다.");
  const by = await currentUser();
  await remove(key);
  await syncEngines();
  await audit(by, "settings.clear", { key });
  done(back, `${key} 삭제됨`);
}

/** 화면 수집 업체: save the entered keys of one provider and, unless intent is "keys", make it the default. */
export async function saveProvider(form: FormData) {
  await requirePerm("system.edit");
  const back = "/settings/providers";
  const p = providerOf(String(form.get("provider") ?? ""));
  if (!p) done(back, "수집 업체를 고르세요.");
  const entered = p.keys.map((k) => [k, String(form.get(k) ?? "").trim()] as const).filter(([, v]) => v);
  if (entered.length && !canEncrypt()) done(back, "서버에 SETTINGS_SECRET이 없어 키를 저장할 수 없습니다.");
  const makeDefault = form.get("intent") !== "keys";
  if (!makeDefault && !entered.length) done(back, "저장할 값을 입력하세요.");
  const by = await currentUser();
  for (const [k, v] of entered) await save(k, v, by);
  if (makeDefault) await save("WEB_PROVIDER", p.key, by);
  await syncEngines();
  await audit(by, "settings.provider.save", { provider: p.key, default: makeDefault, keys: entered.map(([k]) => k) });
  done(back, makeDefault ? `기본 수집 업체를 ${p.name}(으)로 저장했습니다. 다음 수집부터 적용됩니다.` : `${p.name} 접속 정보를 저장했습니다.`);
}

const RANGES: Record<string, [number, number, string]> = {
  SAMPLES: [1, 5, "반복 샘플 수는 1–5 사이입니다."],
  CONCURRENCY: [1, 8, "동시 실행은 1–8 사이입니다."],
  RETRIES: [0, 3, "재시도 횟수는 0–3 사이입니다."],
  MONTHLY_BUDGET_USD: [0, 100000, "월 한도는 0 이상 숫자여야 합니다."],
};

/** Save whichever plain settings the submitted form contains. */
export async function savePlain(form: FormData) {
  await requirePerm("system.edit");
  const back = backOf(form);
  const by = await currentUser();
  const values: Record<string, string> = {};
  for (const d of PLAIN_DEFS) if (form.has(d.key)) values[d.key] = String(form.get(d.key) ?? "").trim();
  for (const [k, [lo, hi, msg]] of Object.entries(RANGES)) {
    if (values[k] === undefined) continue;
    const n = Number(values[k]);
    if (!(values[k] !== "" && n >= lo && n <= hi)) done(back, msg);
  }
  if (values.WEB_PROVIDER !== undefined && !PROVIDERS.some((p) => p.key === values.WEB_PROVIDER)) done(back, "알 수 없는 수집 업체입니다.");
  if (values.GITHUB_REPO && !/^[\w.-]+\/[\w.-]+$/.test(values.GITHUB_REPO)) done(back, "GitHub 저장소는 owner/name 형식입니다.");
  for (const [k, v] of Object.entries(values)) await save(k, v, by);
  await syncEngines();
  await audit(by, "settings.save", { keys: Object.keys(values), mock: values.MOCK_MODE });
  done(back, "저장했습니다.");
}
