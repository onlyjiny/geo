"use client";

import Link from "next/link";
import { useState } from "react";
import { PROVIDERS, screenName } from "@/lib/engines";

type Web = { code: string; label: string; adapter: string; provider: string | null };
const SCREENS = [...new Set(PROVIDERS.flatMap((p) => Object.keys(p.cost)))];

/** Pick the default web-screen provider. Its keys are entered in the key table on the same page. */
export function ProviderForm({ action, current, ready, engines }: {
  action: (f: FormData) => Promise<void>;
  current: string;
  ready: string[]; // providers whose keys are all entered
  engines: Web[]; // web-screen engines in use
}) {
  const [key, setKey] = useState(current);
  const p = PROVIDERS.find((x) => x.key === key) ?? PROVIDERS[0];
  const lost = engines.filter((e) => !e.provider && !(e.adapter in p.cost));

  return (
    <form action={action} className="card stack">
      <div>
        <h2>웹 화면 수집 업체</h2>
        <div className="sub">웹 화면 엔진은 여기서 고른 업체로 수집합니다. 업체에 장애가 나면 다른 업체로 바꾸세요. 다음 수집부터 적용됩니다.</div>
      </div>
      <div className="choice">
        {PROVIDERS.map((x) => (
          <label key={x.key}>
            <input type="radio" name="provider" value={x.key} checked={p.key === x.key} onChange={() => setKey(x.key)} />
            {x.name}
            {x.key === current && <span className="badge blue">사용 중</span>}
            {!ready.includes(x.key) && <span className="badge amber">키 필요</span>}
          </label>
        ))}
      </div>
      <div>
        <div>{p.note}</div>
        <div className="sub">
          지원 화면: {Object.keys(p.cost).map(screenName).join(", ")} · {p.billing} · <a href={p.site} target="_blank" rel="noreferrer">{p.name} 사이트</a>
        </div>
      </div>
      {!ready.includes(p.key) && (
        <div className="notice">{p.name} 키가 없습니다. 위 <a href="#web">웹 화면 수집</a> 칸에 입력하지 않으면 실제 수집 때 이 업체를 쓰는 엔진이 빠집니다.</div>
      )}
      {lost.length > 0 && (
        <div className="error">
          {p.name}(으)로는 수집할 수 없는 엔진: {lost.map((e, i) => (
            <span key={e.code}>{i > 0 && ", "}<Link href={`/settings/engines/${e.code}`}>{e.label}</Link></span>
          ))}. 엔진 편집에서 다른 업체를 고르지 않으면 수집에서 빠집니다.
        </div>
      )}
      <details>
        <summary>업체별 지원 화면·단가 비교</summary>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>화면</th>{PROVIDERS.map((x) => <th key={x.key} className="num">{x.name}</th>)}</tr></thead>
          <tbody>
            {SCREENS.map((a) => (
              <tr key={a}>
                <td>{screenName(a)}</td>
                {PROVIDERS.map((x) => <td key={x.key} className="num">{a in x.cost ? `$${x.cost[a]}` : <span className="sub">지원 안 함</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sub">금액은 답변 1건 기준이며 2026년 12월 각 업체 공개 가격입니다. 업체를 바꾸면 수집 조건이 달라져 점수 추이가 끊겨 보일 수 있습니다.</p>
      </details>
      <div><button className="btn primary" disabled={p.key === current}>{p.key === current ? "사용 중인 업체입니다" : `${p.name}(으)로 바꾸기`}</button></div>
    </form>
  );
}
