export type Fmt = "num" | "pct" | "int" | "usd";

/** Number for a chart; `axis` drops the decimals an axis tick does not need. */
export function show(v: number, fmt: Fmt, axis = false): string {
  if (fmt === "pct") { const p = +(v * 100).toFixed(4); return `${p.toFixed(axis && p % 1 === 0 ? 0 : 1)}%`; }
  if (fmt === "usd") return `$${v.toFixed(axis && v % 1 === 0 ? 0 : 2)}`;
  if (fmt === "int") return Math.round(v).toLocaleString();
  return v.toFixed(axis && v % 1 === 0 ? 0 : 1);
}

/** Our brand (and any single series) is always the first color; everything it is compared with is gray. */
export const OWN = "var(--c1)";
export const OTHER = "#c3c9d2";
/** Text printed on a fill: white only where it stays readable. */
export const inkOn = (color: string) => ([OTHER, "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)"].includes(color) ? "#0b0b0b" : "#fff");

/** Competitors keep one color each on every screen: by brand id, not by rank. Past six they turn gray. */
export function brandColors(brands: { brand_id: number; is_own: boolean }[]): Map<number, string> {
  const rivals = brands.filter((b) => !b.is_own).map((b) => b.brand_id).sort((a, b) => a - b);
  return new Map(brands.map((b) => {
    const i = rivals.indexOf(b.brand_id);
    return [b.brand_id, b.is_own ? OWN : i < 6 ? `var(--c${i + 2})` : OTHER];
  }));
}
