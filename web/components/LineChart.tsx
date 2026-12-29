"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type Fmt, show } from "@/lib/chart";

export type Series = { name: string; color: string; values: (number | null)[]; strong?: boolean };

/** Line chart with a crosshair: hovering anywhere shows every series at the nearest run or month. */
export function LineChart({ series, labels, notes, fmt = "num", max, refs = [], height = 220, title }: {
  series: Series[];
  labels: string[];
  notes?: string[]; // longer label per point, shown in the tooltip
  fmt?: Fmt;
  max?: number; // top of the axis; found from the data when left out
  refs?: { at: number; label: string }[]; // dashed reference lines
  height?: number;
  title: string; // for screen readers
}) {
  const box = useRef<HTMLDivElement>(null);
  const gid = useId();
  const [W, setW] = useState(640);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const n = labels.length;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!n || !all.length) return <p className="muted">공식 수집 결과가 쌓이면 추이가 표시됩니다.</p>;
  const top = max ?? nice(Math.max(...all, ...refs.map((r) => r.at), 0));
  const L = 44, R = 28, T = 14, B = 26, H = height;
  const x = (i: number) => (n === 1 ? (L + W - R) / 2 : L + 8 + (i * (W - L - R - 8)) / (n - 1));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const every = Math.ceil(n / Math.max(2, Math.floor((W - L - R) / 64)));
  const path = (vs: (number | null)[]) => {
    let d = "", pen = false;
    vs.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i)},${y(v)}`; pen = true; });
    return d;
  };
  const near = (px: number) => labels.reduce((b, _, i) => (Math.abs(x(i) - px) < Math.abs(x(b) - px) ? i : b), 0);
  const back = [...series].sort((a, b) => Number(a.strong ?? false) - Number(b.strong ?? false)); // main line on top
  const main = series.length === 1 ? series[0] : series.find((s) => s.strong);

  return (
    <div className="linechart" ref={box}>
      <svg width={W} height={H} role="img" aria-label={title} tabIndex={0}
           onPointerMove={(e) => setAt(near(e.clientX - e.currentTarget.getBoundingClientRect().left))}
           onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
           onKeyDown={(e) => {
             const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
             if (step) { e.preventDefault(); setAt((a) => Math.min(n - 1, Math.max(0, (a ?? (step > 0 ? -1 : n)) + step))); }
           }}>
        {main && (
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={main.color} stopOpacity=".28" /><stop offset="1" stopColor={main.color} stopOpacity=".02" />
          </linearGradient></defs>
        )}
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g * top)} y2={y(g * top)} stroke={g ? "#e7e7e7" : "#c2c2c2"} />
            <text x={L - 8} y={y(g * top) + 4} fontSize="11" textAnchor="end" fill="var(--muted)">{show(g * top, fmt, true)}</text>
          </g>
        ))}
        {refs.map((r) => (
          <g key={r.at}>
            <line x1={L} x2={W - R} y1={y(r.at)} y2={y(r.at)} stroke="#8d95a3" strokeWidth="1.5" strokeDasharray="6 4" opacity=".6" />
            <text x={L + 4} y={y(r.at) - 4} fontSize="11" fill="var(--muted)">{r.label}</text>
          </g>
        ))}
        {labels.map((l, i) => (n - 1 - i) % every === 0 && (
          <text key={i} x={x(i)} y={H - 6} fontSize="11" textAnchor="middle" fill="var(--muted)">{l}</text>
        ))}
        {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#8d95a3" />}
        {main && n > 1 && main.values.every((v) => v !== null) && (
          <path d={`${path(main.values)}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#${gid})`} />
        )}
        {back.map((s) => (
          <g key={s.name}>
            <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.strong ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" />
            {s.values.map((v, i) => v !== null && (i === at || i === n - 1 || n <= 6) && (
              <circle key={i} cx={x(i)} cy={y(v)} r={i === at ? 5.5 : 4} fill={s.color} stroke="#fff" strokeWidth="2" />
            ))}
          </g>
        ))}
        {main && at === null && main.values[n - 1] !== null && (
          <text x={x(n - 1)} y={y(main.values[n - 1]!) - 11} fontSize="13" fontWeight="700" textAnchor="middle" fill="var(--text)">
            {show(main.values[n - 1]!, fmt)}
          </text>
        )}
      </svg>
      {at !== null && (
        <div className="tooltip" style={x(at) > W / 2 ? { right: W - x(at) + 12 } : { left: x(at) + 12 }}>
          <div className="sub">{notes?.[at] ?? labels[at]}</div>
          {[...series].sort((a, b) => (b.values[at] ?? -1) - (a.values[at] ?? -1)).map((s) => (
            <div key={s.name} className="tip-row">
              <i style={{ background: s.color }} /><b>{s.values[at] === null ? "–" : show(s.values[at]!, fmt)}</b> <span>{s.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Round an axis top up to a clean number that divides by four. */
function nice(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 4, 6, 8, 10].map((k) => k * p).find((k) => k >= v) ?? 10 * p;
}
