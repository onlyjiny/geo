import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { GRADES, inkOn, OTHER, OWN } from "@/lib/chart";
import { grade } from "@/lib/format";

/* Charts drawn on the server. `data-tip` shows a tooltip on hover and focus (globals.css). */

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Half-circle gauge for a 0–100 score, with the grade borders marked. */
export function Gauge({ value, label, children }: { value: number; label: string; children?: ReactNode }) {
  const p = (v: number, r: number) => {
    const a = Math.PI * (1 - v / 100);
    return [120 + r * Math.cos(a), 112 - r * Math.sin(a)] as const;
  };
  const arc = (from: number, to: number) => `M${p(from, 88).join(",")}A88,88 0 0 1 ${p(to, 88).join(",")}`;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="gauge">
      <svg viewBox="0 0 240 124" role="img" aria-label={`${label} ${value.toFixed(0)}점, 등급 ${grade(value)}`}>
        {GRADES.map((g, i) => {
          // Each grade is its own zone: solid as far as the score reaches, pale beyond it.
          const from = g.from + (i ? 0.7 : 0), to = (GRADES[i + 1]?.from ?? 100.7) - 0.7;
          const [tx, ty] = p((g.from + (GRADES[i + 1]?.from ?? 100)) / 2, 106);
          return (
            <g key={g.name}>
              <path d={arc(from, to)} fill="none" stroke={g.color} strokeWidth="16" opacity=".2" />
              {v > from && <path d={arc(from, Math.min(v, to))} fill="none" stroke={g.color} strokeWidth="16" />}
              <text x={tx} y={ty + 3} fontSize="10" fontWeight={grade(value) === g.name ? 800 : 400} textAnchor="middle" fill={grade(value) === g.name ? "var(--text)" : "var(--muted)"}>{g.name}</text>
            </g>
          );
        })}
        <text x="120" y="96" fontSize="50" fontWeight="800" textAnchor="middle" fill="var(--text)">{value.toFixed(0)}</text>
        <text x="120" y="118" fontSize="14" fontWeight="600" textAnchor="middle" fill="var(--muted)">{grade(value)} 등급</text>
      </svg>
      {children}
    </div>
  );
}

/** Small trend line for a number tile. */
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), W = 92, H = 34;
  const x = (i: number) => 4 + (i * (W - 10)) / (values.length - 1);
  const y = (v: number) => (hi === lo ? H / 2 : H - 6 - ((v - lo) / (hi - lo)) * (H - 12));
  return (
    <svg width={W} height={H} aria-hidden="true">
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke="var(--tone, var(--c1))" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" opacity=".55" />
      <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r="4" fill="var(--tone, var(--c1))" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

/** Style for a `tinted` card. */
export const tint = (color: string) => ({ "--tone": color }) as CSSProperties;

/** Number tile with its trend and an optional bar on a 0–100% scale. */
export function Tile({ label, value, delta, trend, ratio, color }: { label: ReactNode; value: ReactNode; delta?: ReactNode; trend?: number[]; ratio?: number | null; color?: string }) {
  return (
    <div className={`card kpi tile${color ? " tinted" : ""}`} style={color ? { "--tone": color } as CSSProperties : undefined}>
      <div className="label">{label}</div>
      <div className="row between"><div className="value">{value}</div>{trend && <Spark values={trend} />}</div>
      {ratio != null && <div className="track"><span style={{ width: `${clamp(ratio) * 100}%` }} /></div>}
      {delta && <div className="delta">{delta}</div>}
    </div>
  );
}

export type HBar = {
  key: string | number; label: ReactNode; value: number; text: ReactNode; tip?: string;
  prev?: number | null; own?: boolean; color?: string; note?: ReactNode;
};

/** Horizontal bars. `max` is the value of a full-width bar; `prev` draws a mark at the earlier value. */
export function HBars({ rows, max, labelWidth = 130, textWidth = 64 }: { rows: HBar[]; max?: number; labelWidth?: number; textWidth?: number }) {
  const top = max ?? Math.max(...rows.flatMap((r) => [r.value, r.prev ?? 0]), 0.0001);
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.key} className="hbar" style={{ gridTemplateColumns: `${labelWidth}px minmax(40px, 1fr) minmax(${textWidth}px, auto)` }}>
          <div className="hbar-label">{r.label}</div>
          <div className="hbar-plot" data-tip={r.tip}>
            <span style={{ width: `${clamp(r.value / top) * 100}%`, background: r.color ?? (r.own === false ? OTHER : OWN) }} />
            {r.prev != null && <i style={{ left: `${clamp(r.prev / top) * 100}%` }} />}
          </div>
          <div className="hbar-text">{r.text}{r.note}</div>
        </div>
      ))}
    </div>
  );
}

/** Before → after on a shared 0–100 axis: hollow dot = previous period, filled dot = now. */
export function Dumbbells({ rows, labelWidth = 150 }: {
  rows: { key: string; label: ReactNode; now: number; before: number | null; text: ReactNode; color?: string }[]; labelWidth?: number;
}) {
  const cols = { gridTemplateColumns: `${labelWidth}px minmax(60px, 1fr) 110px` };
  return (
    <div className="hbars dumbbells">
      {rows.map((r) => {
        const b = r.before ?? r.now, lo = Math.min(b, r.now), up = r.now >= b;
        return (
          <div key={r.key} className="hbar" style={cols}>
            <div className="hbar-label">{r.label}</div>
            <div className="db-plot" data-tip={r.before === null ? `현재 ${r.now.toFixed(1)}점 · 직전 없음` : `직전 ${b.toFixed(1)}점 → 현재 ${r.now.toFixed(1)}점`}>
              <span style={{ left: `${lo}%`, width: `${Math.abs(r.now - b)}%`, background: up ? "var(--green)" : "var(--red)" }} />
              {r.before !== null && <i className="was" style={{ left: `${b}%` }} />}
              <i style={{ left: `${r.now}%`, background: r.color }} />
            </div>
            <div className="hbar-text">{r.text}</div>
          </div>
        );
      })}
      <div className="hbar axis" style={cols}><div /><div className="db-axis">{[0, 25, 50, 75, 100].map((t) => <span key={t} style={{ left: `${t}%` }}>{t}</span>)}</div><div /></div>
    </div>
  );
}

/** Signed bars around zero: what pushed a score up or down. */
export function Diverging({ rows, labelWidth = 150 }: { rows: { key: string; label: ReactNode; value: number; text: ReactNode; tip?: string }[]; labelWidth?: number }) {
  const top = Math.max(...rows.map((r) => Math.abs(r.value)), 0.0001);
  return (
    <div className="hbars">
      {rows.map((r) => {
        const w = (Math.abs(r.value) / top) * 50;
        return (
          <div key={r.key} className="hbar" style={{ gridTemplateColumns: `${labelWidth}px minmax(60px, 1fr) 64px` }}>
            <div className="hbar-label">{r.label}</div>
            <div className="dv-plot" data-tip={r.tip}>
              <span className={r.value >= 0 ? "pos" : "neg"} style={{ width: `${w}%`, [r.value >= 0 ? "left" : "right"]: "50%" }} />
            </div>
            <div className="hbar-text">{r.text}</div>
          </div>
        );
      })}
    </div>
  );
}

export type Seg = { key: string | number; name: string; value: number; color: string; href?: string; tip?: string; on?: boolean };

/** One whole split into parts. The share is printed inside a part when it fits. */
export function Split({ parts, thin = false }: { parts: Seg[]; thin?: boolean }) {
  const sum = parts.reduce((a, p) => a + p.value, 0);
  if (!sum) return <div className="splitbar empty" />;
  return (
    <div className={`splitbar${thin ? " thin" : ""}`}>
      {parts.filter((p) => p.value > 0).map((p) => {
        const share = p.value / sum;
        const props = {
          style: { flexGrow: p.value, background: p.color, color: inkOn(p.color) },
          className: p.on ? "on" : undefined,
          "data-tip": p.tip ?? `${p.name} ${(share * 100).toFixed(1)}% (${p.value.toLocaleString()}건)`,
        };
        const text = !thin && share >= 0.07 ? `${(share * 100).toFixed(0)}%` : "";
        return p.href
          ? <Link key={p.key} href={p.href} aria-label={props["data-tip"]} {...props}>{text}</Link>
          : <span key={p.key} {...props}>{text}</span>;
      })}
    </div>
  );
}

export function Legend({ items }: { items: { name: string; color: string; line?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((i) => <span key={i.name} className="key"><i className={i.line ? "line" : undefined} style={{ background: i.color }} />{i.name}</span>)}
    </div>
  );
}

/** The GEO Score as 100 points: each block is one area's points, filled as far as we earned them. */
export function Earned({ parts }: { parts: { label: string; weight: number; score: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.weight, 0);
  return (
    <div className="earned">
      {parts.map((p) => {
        const full = (p.weight / total) * 100, got = (full * p.score) / 100;
        return (
          <div key={p.label} style={{ flexGrow: p.weight, "--tone": p.color } as CSSProperties} data-tip={`${p.label}: ${full.toFixed(0)}점 중 ${got.toFixed(1)}점 (영역 점수 ${p.score.toFixed(0)})`}>
            <div className="earned-block"><span style={{ width: `${clamp(p.score / 100) * 100}%` }} /></div>
            <div className="earned-label">{p.label}</div>
            <div className="earned-num"><b>{got.toFixed(1)}</b> / {full.toFixed(0)}</div>
          </div>
        );
      })}
    </div>
  );
}

/** A percentage with its bar, for a table cell. */
export function CellBar({ value, text, own = true, tip, color }: { value: number; text: ReactNode; own?: boolean; tip?: string; color?: string }) {
  return (
    <div className="cellbar" data-tip={tip}>
      <span>{text}</span><div><i style={{ width: `${clamp(value) * 100}%`, background: color ?? (own ? OWN : OTHER) }} /></div>
    </div>
  );
}

/** Exact numbers behind a chart, folded away. */
export function TableView({ children, label = "표로 보기" }: { children: ReactNode; label?: string }) {
  return <details className="tableview"><summary>{label}</summary><div style={{ overflowX: "auto" }}>{children}</div></details>;
}
