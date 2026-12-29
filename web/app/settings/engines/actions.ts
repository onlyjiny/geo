"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { currentUser, requirePerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ADAPTERS, CHANNEL_LABEL, providerOf, routeOf, unitCostFor, VENDORS, type Channel } from "@/lib/engines";
import { effective, syncEngines } from "@/lib/settings";

function back(path: string, msg: string): never {
  revalidatePath("/", "layout");
  redirect(`${path}?msg=${encodeURIComponent(msg)}`);
}

async function common(form: FormData, path: string, adapter: string) {
  const web = ADAPTERS[adapter]?.channel === "browser";
  const provider = web ? String(form.get("provider") ?? "").trim() || null : null; // null = the default provider
  if (provider && !(adapter in (providerOf(provider)?.cost ?? {}))) back(path, "고른 수집 업체는 이 엔진의 화면을 지원하지 않습니다.");
  const label = String(form.get("label") ?? "").trim();
  const model = String(form.get("model") ?? "").trim() || null;
  const samplesRaw = String(form.get("samples") ?? "").trim();
  const samples = samplesRaw ? Number(samplesRaw) : null;
  // Listed models and web-screen collection have a known price; the form value is used otherwise.
  const known = web ? routeOf({ adapter, provider }, (await effective()).WEB_PROVIDER)?.cost ?? 0 : unitCostFor(adapter, model);
  const unit = known ?? Number(form.get("unit_cost_usd") ?? 0);
  if (samples !== null && !(Number.isInteger(samples) && samples >= 1 && samples <= 5)) back(path, "반복 횟수는 1–5 사이이거나 비워 두세요.");
  if (!(unit >= 0 && unit < 10)) back(path, "호출당 예상 비용은 0–10 사이 숫자입니다.");
  if (model && !/^[\w.:\-/]+$/.test(model)) back(path, "모델 이름에는 영문, 숫자, . - _ : / 만 쓸 수 있습니다.");
  return { label, model, samples, unit, provider };
}

/** Add an engine: pick a vendor and a channel; the adapter decides how it is collected. */
export async function createEngine(form: FormData) {
  await requirePerm("engines.edit");
  const path = "/settings/engines/new";
  const vendor = VENDORS.find((v) => v.key === form.get("vendor"));
  const channel = form.get("channel") as Channel;
  const spec = vendor && (channel === "api" ? vendor.api : channel === "browser" ? vendor.browser : undefined);
  if (!vendor || !spec) back(path, "엔진과 수집 방식을 고르세요. 지원하지 않는 조합입니다.");
  const c = await common(form, path, spec.adapter);
  const model = channel === "api" ? c.model : null;
  const label = c.label || `${vendor.name} (${CHANNEL_LABEL[channel]}${model ? ` · ${model}` : ""})`;
  const db = sql();
  const [{ n }] = await db`select count(*)::int as n from engines where adapter = ${spec.adapter}`;
  const code = n === 0 ? spec.adapter : `${spec.adapter}_${n + 1}`;
  const [{ m }] = await db`select coalesce(max(sort_order), 0)::int as m from engines`;
  const [dupe] = await db`select code from engines where label = ${label}`;
  if (dupe) back(path, `'${label}' 이름의 엔진이 이미 있습니다. 표시 이름을 바꾸세요.`);
  await db`
    insert into engines (code, label, engine, channel, adapter, model, provider, samples, unit_cost_usd, sort_order, active, builtin)
    values (${code}, ${label}, ${vendor.name}, ${channel}, ${spec.adapter}, ${model}, ${c.provider}, ${c.samples}, ${c.unit}, ${m + 1}, true, false)
    on conflict (code) do nothing`;
  const by = await currentUser();
  await audit(by, "engine.create", { code, label, adapter: spec.adapter, model, provider: c.provider });
  const on = await syncEngines();
  const route = routeOf({ adapter: spec.adapter, provider: c.provider }, (await effective()).WEB_PROVIDER);
  back("/settings/engines", on.includes(code)
    ? `'${label}'을(를) 추가했습니다.`
    : `'${label}'을(를) 추가했습니다. ${route ? `${route.keys.join(", ")} 키를 넣으면 수집됩니다.` : "기본 수집 업체가 이 화면을 지원하지 않으니 엔진 편집에서 업체를 고르세요."}`);
}

export async function updateEngine(form: FormData) {
  await requirePerm("engines.edit");
  const code = String(form.get("code") ?? "");
  const path = `/settings/engines/${code}`;
  const [e] = await sql()`select * from engines where code = ${code}`;
  if (!e) back("/settings/engines", "엔진을 찾을 수 없습니다.");
  const c = await common(form, path, e.adapter);
  if (!c.label) back(path, "표시 이름을 입력하세요.");
  const [dupe] = await sql()`select code from engines where label = ${c.label} and code <> ${code}`;
  if (dupe) back(path, `'${c.label}' 이름의 엔진이 이미 있습니다.`);
  await sql()`
    update engines set label = ${c.label}, model = ${e.channel === "api" ? c.model : null}, provider = ${c.provider},
      samples = ${c.samples}, unit_cost_usd = ${c.unit}
    where code = ${code}`;
  await syncEngines(); // the provider may lack its key
  await audit(await currentUser(), "engine.update", { code, label: c.label, model: c.model, provider: c.provider, samples: c.samples });
  back("/settings/engines", "저장했습니다.");
}

export async function setEngineActive(form: FormData) {
  await requirePerm("engines.edit");
  const code = String(form.get("id") ?? "");
  const active = form.get("active") === "1";
  await sql()`update engines set active = ${active} where code = ${code}`;
  await audit(await currentUser(), "engine.active", { code, active });
  await syncEngines();
  back("/settings/engines", active ? "엔진을 켰습니다." : "엔진을 껐습니다. 다음 수집부터 빠집니다.");
}

/** Only engines added here and never collected can be deleted; others are turned off instead. */
export async function deleteEngine(form: FormData) {
  await requirePerm("engines.edit");
  const code = String(form.get("id") ?? "");
  const [{ n }] = await sql()`select count(*)::int as n from responses where engine_code = ${code}`;
  if (n > 0) back(`/settings/engines/${code}`, `수집한 응답이 ${n}건 있어 삭제할 수 없습니다. 대신 사용을 끄세요.`);
  const [e] = await sql()`delete from engines where code = ${code} and not builtin returning label`;
  if (!e) back(`/settings/engines/${code}`, "기본 엔진은 삭제할 수 없습니다. 대신 사용을 끄세요.");
  await audit(await currentUser(), "engine.delete", { code, label: e.label });
  back("/settings/engines", `'${e.label}'을(를) 삭제했습니다.`);
}
