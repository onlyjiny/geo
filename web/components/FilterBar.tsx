"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

type Props = {
  value: { period: string; engine: string; channel: string; product: string };
  periods: readonly { value: string; label: string }[];
  engines: { code: string; label: string; channel: string }[];
  products: string[];
};

/** FR-VIS-02 filters. Each change reloads the page with the filters in the query string. */
export function FilterBar({ value, periods, engines, products }: Props) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();

  function set(key: keyof Props["value"], v: string) {
    const next = { ...value, [key]: v };
    // An engine has one channel; drop a channel filter that would exclude it.
    if (key === "engine" && v) next.channel = "";
    if (key === "channel" && v && next.engine && engines.find((e) => e.code === next.engine)?.channel !== v) next.engine = "";
    const q = new URLSearchParams();
    if (next.period !== "latest") q.set("period", next.period);
    for (const k of ["engine", "channel", "product"] as const) if (next[k]) q.set(k, next[k]);
    start(() => router.push(q.size ? `${path}?${q}` : path));
  }

  const reset = value.period !== "latest" || value.engine || value.channel || value.product;
  return (
    <div className="filters" aria-busy={pending}>
      <label>
        <span>기간</span>
        <select value={value.period} onChange={(e) => set("period", e.target.value)}>
          {periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      <label>
        <span>엔진</span>
        <select value={value.engine} onChange={(e) => set("engine", e.target.value)}>
          <option value="">전체</option>
          {engines.map((e) => <option key={e.code} value={e.code}>{e.label}</option>)}
        </select>
      </label>
      <label>
        <span>채널</span>
        <select value={value.channel} onChange={(e) => set("channel", e.target.value)}>
          <option value="">전체</option>
          <option value="browser">화면</option>
          <option value="api">API</option>
        </select>
      </label>
      <label>
        <span>상품</span>
        <select value={value.product} onChange={(e) => set("product", e.target.value)}>
          <option value="">전체</option>
          {products.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
      {reset && (
        <button type="button" className="btn" onClick={() => start(() => router.push(path))}>초기화</button>
      )}
      {pending && <span className="sub">불러오는 중…</span>}
    </div>
  );
}
