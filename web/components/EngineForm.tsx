"use client";

import Link from "next/link";
import { useState } from "react";
import { CHANNEL_LABEL, VENDORS, type Channel } from "@/lib/engines";

type Existing = { code: string; label: string; engine: string; channel: Channel; model: string | null; samples: number | null; unit_cost_usd: number };

/** Add (vendor + channel choice) or edit an engine. Unsupported combinations are disabled with the reason. */
export function EngineForm({ action, engine, defaults }: {
  action: (f: FormData) => Promise<void>;
  engine?: Existing;
  defaults: { samples: string; models: Record<string, string> };
}) {
  const [vendorKey, setVendor] = useState(engine ? "" : "claude");
  const vendor = VENDORS.find((v) => v.key === vendorKey);
  const [channel, setChannel] = useState<Channel>("api");
  const spec = vendor && (channel === "api" ? vendor.api : vendor.browser);
  const [unit, setUnit] = useState<string>(engine ? String(engine.unit_cost_usd) : String(VENDORS[2].api!.unitCost));
  const isApi = engine ? engine.channel === "api" : channel === "api";
  const defaultModel = engine ? defaults.models[engine.code] : spec && "defaultModel" in spec ? defaults.models[spec.adapter] : "";

  const pick = (vk: string, ch: Channel) => {
    const v = VENDORS.find((x) => x.key === vk);
    const ok = v && (ch === "api" ? v.api : v.browser) ? ch : v?.api ? "api" : "browser";
    setVendor(vk);
    setChannel(ok);
    const s = v && (ok === "api" ? v.api : v.browser);
    if (s) setUnit(String(s.unitCost));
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
                <input type="radio" name="channel" value="api" checked={channel === "api"} disabled={!vendor?.api} onChange={() => setChannel("api")} />
                공식 API — 개발자용 API로 질문 (모델 지정 가능)
              </label>
              <label>
                <input type="radio" name="channel" value="browser" checked={channel === "browser"} disabled={!vendor?.browser} onChange={() => setChannel("browser")} />
                웹 화면 — 실제 사용자가 보는 화면 결과 (수집 대행 DataForSEO)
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
          <span>모델 {isApi ? "" : "(웹 화면은 서비스 기본 모델)"}</span>
          <input type="text" name="model" defaultValue={engine?.model ?? ""} disabled={!isApi}
                 placeholder={isApi ? `기본값: ${defaultModel || "-"}` : "기본 모델"} />
        </label>
        <label className="field">
          <span>반복 샘플 수</span>
          <input type="number" name="samples" min={1} max={5} defaultValue={engine?.samples ?? ""} placeholder={`기본값 ${defaults.samples}회`} />
        </label>
        <label className="field">
          <span>호출당 예상 비용 (USD)</span>
          <input type="number" name="unit_cost_usd" min={0} step="0.001" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </label>
      </div>
      <div className="sub">예상 비용은 실행 전 비용 추정과 월 한도 확인에 씁니다. 실제 비용은 수집 후 응답별로 기록됩니다.</div>
      <div className="row">
        <button className="btn primary" disabled={!engine && !spec}>{engine ? "저장" : "추가"}</button>
        <Link className="btn" href="/settings/engines">취소</Link>
      </div>
    </form>
  );
}
