// Brand matching, same rules as worker/geo_worker/analyze.py (rule_analyze / find_products):
// a brand is mentioned when any of its terms appears in the answer (case-insensitive).

export type BrandTerms = {
  id: number;
  name: string;
  name_en: string | null;
  aliases: string[];
  variants: string[];
  products: string[];
  domains: string[];
  is_own: boolean;
  tracked: boolean;
};

export function terms(b: Pick<BrandTerms, "name" | "name_en" | "aliases" | "variants">): string[] {
  return [...new Set([b.name, b.name_en ?? "", ...b.aliases, ...b.variants].map((t) => t.trim()).filter(Boolean))];
}

export type Hit = { term: string; brand: string; kind: "own" | "competitor" | "product"; at: number };

export function match(text: string, brands: BrandTerms[]): Hit[] {
  const lower = text.toLowerCase();
  const hits: Hit[] = [];
  for (const b of brands) {
    if (!b.is_own && !b.tracked) continue;
    for (const t of terms(b)) {
      const at = lower.indexOf(t.toLowerCase());
      if (at >= 0) hits.push({ term: t, brand: b.name, kind: b.is_own ? "own" : "competitor", at });
    }
    if (b.is_own) {
      for (const p of b.products) {
        const at = lower.indexOf(p.toLowerCase());
        if (p && at >= 0) hits.push({ term: p, brand: p, kind: "product", at });
      }
    }
  }
  // Same as the worker: products count only when the own brand is mentioned too.
  const own = hits.some((h) => h.kind === "own");
  return hits.filter((h) => own || h.kind !== "product").sort((a, b) => a.at - b.at);
}

/** Terms already used by another brand (a term must point to one brand only). */
export function clashes(mine: string[], others: BrandTerms[]): string[] {
  const taken = new Map<string, string>();
  for (const o of others) for (const t of terms(o)) taken.set(t.toLowerCase(), o.name);
  return mine.filter((t) => taken.has(t.toLowerCase())).map((t) => `'${t}'(${taken.get(t.toLowerCase())})`);
}
