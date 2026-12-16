import { type BrandTerms, terms } from "@/lib/matching";

type Kind = "own" | "comp" | "prod" | "risk" | "link";
type Span = { start: number; end: number; kind: Kind; title: string };

const URL_RE = /https?:\/\/[^\s)\]}>"'，。]+/g;

function find(text: string, needle: string, kind: Kind, title: string, out: Span[]) {
  if (!needle) return;
  const hay = text.toLowerCase(), n = needle.toLowerCase();
  for (let at = hay.indexOf(n); at >= 0; at = hay.indexOf(n, at + n.length)) {
    out.push({ start: at, end: at + n.length, kind, title });
  }
}

/** Answer text with brand names, own products, URLs and the risk evidence sentence marked (FR-VIS-04). */
export function Highlight({ text, brands, evidence }: { text: string; brands: BrandTerms[]; evidence?: string | null }) {
  const spans: Span[] = [];
  if (evidence) {
    // Evidence may be several sentences joined by " / " or newlines; mark each one found verbatim.
    for (const part of evidence.split(/\s*(?:\/|\n)\s*/)) if (part.length >= 8) find(text, part.trim(), "risk", "규제 위험 표현 근거", spans);
  }
  for (const m of text.matchAll(URL_RE)) spans.push({ start: m.index!, end: m.index! + m[0].length, kind: "link", title: "링크" });
  for (const b of brands) {
    if (!b.is_own && !b.tracked) continue;
    for (const t of terms(b)) find(text, t, b.is_own ? "own" : "comp", b.is_own ? `자사 (${b.name})` : `경쟁사 (${b.name})`, spans);
  }
  // Same rule as the worker: own products count only when the own brand is mentioned.
  if (spans.some((s) => s.kind === "own")) {
    for (const b of brands) if (b.is_own) for (const p of b.products) find(text, p, "prod", "자사 상품", spans);
  }
  // Risk sentences wrap other marks; resolve the rest by earliest start, then longest match.
  const risk = spans.filter((s) => s.kind === "risk").sort((a, b) => a.start - b.start);
  const inline = spans.filter((s) => s.kind !== "risk").sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Span[] = [];
  for (const s of inline) if (!kept.length || s.start >= kept[kept.length - 1].end) kept.push(s);

  const renderInline = (from: number, to: number, keyBase: string) => {
    const out: React.ReactNode[] = [];
    let pos = from;
    for (const s of kept) {
      if (s.end <= from || s.start >= to) continue;
      const a = Math.max(s.start, from), b = Math.min(s.end, to);
      if (a > pos) out.push(text.slice(pos, a));
      out.push(<mark key={`${keyBase}-${a}`} className={s.kind} title={s.title}>{text.slice(a, b)}</mark>);
      pos = b;
    }
    if (pos < to) out.push(text.slice(pos, to));
    return out;
  };

  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const r of risk) {
    if (r.start < pos) continue;
    out.push(...renderInline(pos, r.start, `t${pos}`));
    out.push(<mark key={`r${r.start}`} className="risk" title={r.title}>{renderInline(r.start, r.end, `r${r.start}`)}</mark>);
    pos = r.end;
  }
  out.push(...renderInline(pos, text.length, `t${pos}`));
  return <>{out}</>;
}

export function HighlightLegend() {
  return (
    <div className="legend">
      <mark className="own">자사</mark>
      <mark className="comp">경쟁사</mark>
      <mark className="prod">자사 상품</mark>
      <mark className="link">링크</mark>
      <mark className="risk">위험 표현 근거</mark>
    </div>
  );
}
