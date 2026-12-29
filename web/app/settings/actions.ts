"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { currentUser, requirePerm } from "@/lib/auth";
import { providerOf, PROVIDERS } from "@/lib/engines";
import { checkHoneybKey } from "@/lib/honeyb";
import { canEncrypt, effective, isKnown, isSecret, remove, save, syncEngines, PLAIN_DEFS } from "@/lib/settings";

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
  const check = key === "HONEYB_API_KEY" ? await checkHoneybKey(value) : null;
  if (check === "refused") done(back, HONEYB_REFUSED + " 저장하지 않았습니다.");
  const by = await currentUser();
  await save(key, value, by);
  await syncEngines();
  await audit(by, "settings.secret.save", { key }); // the value is never logged
  done(back, `${key} 저장됨` + (check === "ok" ? " · Honeyb 연결을 확인했습니다. 잔액은 콘솔에서 확인하세요." : check ? " · Honeyb에 연결하지 못해 키를 확인하지는 못했습니다." : ""));
}

const HONEYB_REFUSED = "Honeyb가 이 키를 인정하지 않습니다. Workspace 키가 아닌 플랫폼 키(hb_live_로 시작)인지 확인하세요.";

/** Check the Honeyb key in use without starting a collection. */
export async function testHoneyb() {
  await requirePerm("system.edit");
  const key = (await effective()).HONEYB_API_KEY;
  if (!key) done("/settings/keys", "Honeyb 키가 없습니다.");
  const r = await checkHoneybKey(key);
  done("/settings/keys", r === "ok" ? "Honeyb가 키를 인정했습니다. 그래도 수집에 실패하면 잔액을 확인하세요."
    : r === "refused" ? HONEYB_REFUSED : "Honeyb에 연결하지 못했습니다. 잠시 뒤 다시 확인하세요.");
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

/** Choose the default web-screen provider. */
export async function saveProvider(form: FormData) {
  await requirePerm("system.edit");
  const back = "/settings/keys";
  const p = providerOf(String(form.get("provider") ?? ""));
  if (!p) done(back, "수집 업체를 고르세요.");
  const by = await currentUser();
  await save("WEB_PROVIDER", p.key, by);
  await syncEngines();
  await audit(by, "settings.provider.save", { provider: p.key });
  done(back, `웹 화면 수집 업체를 ${p.name}(으)로 바꿨습니다. 다음 수집부터 적용됩니다.`);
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
