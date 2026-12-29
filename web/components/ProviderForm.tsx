"use client";

import Link from "next/link";
import { useState } from "react";
import { PROVIDERS, screenName } from "@/lib/engines";

type Field = { key: string; label: string; placeholder?: string; stored: string | null };
type Web = { code: string; label: string; adapter: string; provider: string | null };

/** Pick the default web-screen provider and enter what it needs. Stored keys are never sent here, only a masked hint. */
export function ProviderForm({ action, current, fields, engines, canSave }: {
  action: (f: FormData) => Promise<void>;
  current: string;
  fields: Record<string, Field[]>;
  engines: Web[]; // web-screen engines in use
  canSave: boolean;
}) {
  const [key, setKey] = useState(current);
  const p = PROVIDERS.find((x) => x.key === key) ?? PROVIDERS[0];
  const follow = engines.filter((e) => !e.provider);
  const lost = follow.filter((e) => !(e.adapter in p.cost));
  const missing = fields[p.key].some((f) => !f.stored);

  return (
    <form action={action} className="card stack">
      <div>
        <h2>기본 수집 업체</h2>
        <div className="sub">웹 화면 엔진은 여기서 고른 업체로 수집합니다. 업체에 장애가 나면 다른 업체로 바꾸세요. 다음 수집부터 적용됩니다.</div>
      </div>
      <div className="choice">
        {PROVIDERS.map((x) => (
          <label key={x.key}>
            <input type="radio" name="provider" value={x.key} checked={p.key === x.key} onChange={() => setKey(x.key)} />
            {x.name}{x.key === current && <span className="badge green">사용 중</span>}
          </label>
        ))}
      </div>
      <div>
        <div>{p.note}</div>
        <div className="sub">
          지원 화면: {Object.keys(p.cost).map(screenName).join(", ")} · {p.billing} · <a href={p.site} target="_blank" rel="noreferrer">{p.name} 사이트</a>
        </div>
      </div>
      {lost.length > 0 && (
        <div className="error">
          {p.name}(으)로는 수집할 수 없는 엔진: {lost.map((e, i) => (
            <span key={e.code}>{i > 0 && ", "}<Link href={`/settings/engines/${e.code}`}>{e.label}</Link></span>
          ))}. 엔진 편집에서 다른 업체를 고르지 않으면 수집에서 빠집니다.
        </div>
      )}
      <div className="form-grid" key={p.key}>
        {fields[p.key].map((f) => (
          <label className="field" key={f.key}>
            <span>{f.label}</span>
            <input type="password" name={f.key} autoComplete="off" disabled={!canSave}
                   placeholder={f.stored ? `저장됨 ${f.stored} (바꿀 때만 입력)` : f.placeholder ?? "입력하세요"} />
          </label>
        ))}
      </div>
      {missing && <div className="sub">접속 정보가 없으면 실제 수집 때 이 업체를 쓰는 엔진이 빠집니다.</div>}
      <div className="row">
        <button className="btn primary" name="intent" value="default">{p.key === current ? "저장" : `${p.name}(으)로 바꾸기`}</button>
        {p.key !== current && <button className="btn" name="intent" value="keys">접속 정보만 저장</button>}
      </div>
    </form>
  );
}
