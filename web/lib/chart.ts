export type Fmt = "num" | "pct" | "int" | "usd";

/** Number for a chart; `axis` drops the decimals an axis tick does not need. */
export function show(v: number, fmt: Fmt, axis = false): string {
  if (fmt === "pct") { const p = +(v * 100).toFixed(4); return `${p.toFixed(axis && p % 1 === 0 ? 0 : 1)}%`; }
  if (fmt === "usd") return `$${v.toFixed(axis && v % 1 === 0 ? 0 : 2)}`;
  if (fmt === "int") return Math.round(v).toLocaleString();
  return v.toFixed(axis && v % 1 === 0 ? 0 : 1);
}

/** Our brand (and any plain single series) is always the first color; "everything else" is gray. */
export const OWN = "var(--c1)";
export const OTHER = "#c3c9d2";

/** Every score area and the metric behind it keep one color on all screens. */
export const AREA = {
  visibility: "var(--c1)", // mention rate
  citation: "var(--c3)", // citation rate
  competitive: "var(--c7)", // share of voice
  perception: "var(--c5)", // sentiment, risk
  readiness: "var(--c4)", // site audit
} as const;

/** Grade zones of a 0–100 score. */
export const GRADES = [
  { from: 0, name: "F", color: "var(--c8)" },
  { from: 35, name: "D", color: "var(--c4)" },
  { from: 50, name: "C", color: "var(--c3)" },
  { from: 65, name: "B", color: "var(--c1)" },
  { from: 80, name: "A", color: "var(--c6)" },
] as const;
export const gradeColor = (v: number) => [...GRADES].reverse().find((g) => v >= g.from)?.color ?? GRADES[0].color;

/** Text printed on a fill: white only where it stays readable. */
export const inkOn = (color: string) => ([OTHER, "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)"].includes(color) ? "#0b0b0b" : "#fff");

/** One color per competitor, by brand id and not by rank. Pass every brand of the project. Past seven they turn gray. */
export function brandColors(brands: { brand_id: number; is_own: boolean }[]): Map<number, string> {
  const rivals = brands.filter((b) => !b.is_own).map((b) => b.brand_id).sort((a, b) => a - b);
  return new Map(brands.map((b) => {
    const i = rivals.indexOf(b.brand_id);
    return [b.brand_id, b.is_own ? OWN : i < 7 ? `var(--c${i + 2})` : OTHER];
  }));
}
