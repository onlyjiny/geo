"use client";

import Link from "next/link";
import { useState } from "react";
import { CALL_PROFILE, CHANNEL_LABEL, MODELS, providerOf, providersFor, routeOf, unitCostFor, VENDORS, type Channel } from "@/lib/engines";

type Existing = { code: string; label: string; engine: string; channel: Channel; adapter: string; model: string | null; provider: string | null; samples: number | null; unit_cost_usd: number };

const CUSTOM = "__custom";

/** Add (vendor + channel choice) or edit an engine. Unsupported combinations are disabled with the reason.
 *  API models are picked from the vendor's list (or typed in); the per-call cost follows the model. */
export function EngineForm({ action, engine, defaults }: {
  action: (f: FormData) => Promise<void>;
  engine?: Existing;
  defaults: { samples: string; models: Record<string, string>; provider: string };
}) {
  const [vendorKey, setVendor] = useState(engine ? "" : "claude");
  const vendor = VENDORS.find((v) => v.key === vendorKey);
  const [channel, setChannel] = useState<Channel>("api");
  const spec = vendor && (channel === "api" ? vendor.api : vendor.browser);
  const listed = (m: string | null | undefined) => Boolean(engine && m && MODELS[engine.adapter]?.some((x) => x.id === m));
  const [choice, setChoice] = useState(engine?.model ? (listed(engine.model) ? engine.model : CUSTOM) : "");
  const [custom, setCustom] = useState(engine?.model && !listed(engine.model) ? engine.model : "");
  const [manualUnit, setManualUnit] = useState(engine ? String(engine.unit_cost_usd) : "");
  const [provider, setProvider] = useState(engine?.provider ?? ""); // "" = follow the default provider
  const adapter = engine ? engine.adapter : spec?.adapter ?? "";
  const isApi = engine ? engine.channel === "api" : channel === "api";
  const defaultModel = defaults.models[adapter] ?? "";
  const options = MODELS[adapter] ?? [];
  const model = choice === CUSTOM ? custom.trim() : choice; // "" = follow the default setting
  const route = !isApi && adapter ? routeOf({ adapter, provider }, defaults.provider) : null;
  const defaultProvider = providerOf(defaults.provider);
  const auto = isApi ? unitCostFor(adapter, choice === CUSTOM ? model : model || defaultModel) : route?.cost ?? 0;
  const unit = auto ?? manualUnit;

  const pick = (vk: string, ch: Channel) => {
    const v = VENDORS.find((x) => x.key === vk);
    const ok = v && (ch === "api" ? v.api : v.browser) ? ch : v?.api ? "api" : "browser";
    setVendor(vk);
    setChannel(ok);
    setChoice("");
    setCustom("");
    setProvider("");
  };

  return (
    <form action={action} className="card stack">
      {engine && <input type="hidden" name="code" value={engine.code} />}
      {!engine && (
        <>
          <div className="field">
            <span>엔진</span>
            <div className="choice">
              {VENDORS.map((v) => (
                <label key={v.key}>
                  <input type="radio" name="vendor" value={v.key} checked={vendorKey === v.key} disabled={!v.api && !v.browser}
                         onChange={() => pick(v.key, channel)} />
                  {v.name}
                </label>
              ))}
            </div>
          </div>
          <div className="field">
            <span>수집 방식</span>
            <div className="choice">
              <label>
                <input type="radio" name="channel" value="api" checked={channel === "api"} disabled={!vendor?.api} onChange={() => { setChannel("api"); setChoice(""); }} />
                공식 API — 개발자용 API로 질문 (모델 지정 가능)
              </label>
              <label>
                <input type="radio" name="channel" value="browser" checked={channel === "browser"} disabled={!vendor?.browser} onChange={() => setChannel("browser")} />
                웹 화면 — 실제 사용자가 보는 화면 결과
              </label>
            </div>
            {vendor?.note && <span className="sub">{vendor.note}</span>}
          </div>
        </>
      )}
      {engine && (
        <div className="sub">엔진 <b>{engine.engine}</b> · 수집 방식 <b>{CHANNEL_LABEL[engine.channel]}</b> (추가한 뒤에는 바꿀 수 없습니다. 다른 방식이 필요하면 새로 추가하세요.)</div>
      )}
      <div className="form-grid">
        <label className="field">
          <span>표시 이름</span>
          <input type="text" name="label" defaultValue={engine?.label} placeholder="비우면 자동 (예: Claude (API · 모델))" required={Boolean(engine)} />
        </label>
        <label className="field">
          <span>{isApi ? "모델" : "화면 수집 업체 (모델은 서비스 기본)"}</span>
          {isApi ? (
            <>
              <select value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">기본값 따름 ({defaultModel || "-"})</option>
                {options.map((m) => <option key={m.id} value={m.id}>{m.label} — {m.id}</option>)}
                <option value={CUSTOM}>목록에 없는 모델 직접 입력…</option>
              </select>
              {choice === CUSTOM && (
                <input type="text" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="모델 ID (예: gpt-5.2)" required />
              )}
              <input type="hidden" name="model" value={model} />
            </>
          ) : (
            <select name="provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="">
                기본값 따름 ({defaultProvider?.name ?? "-"}{defaultProvider && !(adapter in defaultProvider.cost) ? " — 이 화면 지원 안 함" : ""})
              </option>
              {providersFor(adapter).map((p) => <option key={p.key} value={p.key}>{p.name} — ${p.cost[adapter]}/건</option>)}
            </select>
          )}
        </label>
        <label className="field">
          <span>반복 샘플 수</span>
          <input type="number" name="samples" min={1} max={5} defaultValue={engine?.samples ?? ""} placeholder={`기본값 ${defaults.samples}회`} />
        </label>
        <label className="field">
          <span>호출당 예상 비용 (USD)</span>
          {auto !== null ? (
            <>
              <input type="text" value={isApi || route ? `$${auto}` : "수집 안 됨"} readOnly />
              <input type="hidden" name="unit_cost_usd" value={auto} />
            </>
          ) : (
            <input type="number" name="unit_cost_usd" min={0} step="0.0001" value={manualUnit} required
                   onChange={(e) => setManualUnit(e.target.value)} placeholder="목록에 없는 모델은 직접 입력" />
          )}
        </label>
      </div>
      <div className="sub">
        {auto === null
          ? "목록에 없는 모델이라 단가를 알 수 없어 호출당 비용을 직접 입력합니다."
          : isApi
            ? `호출당 비용은 모델 단가로 자동 계산합니다 (${CALL_PROFILE[adapter]?.basis}).`
            : route
              ? `웹 화면 수집은 ${route.provider?.name}의 답변 1건 단가입니다.`
              : "지금 고른 업체는 이 화면을 지원하지 않아 수집되지 않습니다. 다른 업체를 고르세요."}
        {" "}실행 전 비용 추정과 월 한도 확인에 쓰며, 실제 비용은 수집 후 응답별로 기록됩니다.
      </div>
      <div className="row">
        <button className="btn primary" disabled={!engine && !spec}>{engine ? "저장" : "추가"}</button>
        <Link className="btn" href="/settings/engines">취소</Link>
      </div>
    </form>
  );
}
