// Competition analysis (FR-CMP-01·02·03): share of voice by mention, position and citation,
// product × brand heatmap, and the main changes against the previous period.
import { brandColors, OTHER } from "./chart";
import { sql } from "./db";
import { type Filters, PROJECT_ID, where } from "./metrics";
import { BRAND_SQL } from "./taxonomy";

export type BrandRow = {
  brand_id: number;
  name: string;
  is_own: boolean;
  w: number; // Σ 1/position
  mentions: number; // answers that mention the brand
  first: number; // answers where it is mentioned first
  pos_sum: number;
  cited: number; // answers citing one of its domains
  sent_n: number; // answers with a brand sentiment from the LLM analyzer
  sent_pos: number;
  sent_neg: number;
};

export type Cell = BrandRow & { product: string; engine_code: string };

export type Share = {
  brand_id: number;
  name: string;
  is_own: boolean;
  sov: number; // position-weighted (same as the GEO Score)
  sov_mention: number;
  sov_cited: number;
  mention_rate: number;
  first_rate: number;
  avg_position: number | null;
  cited: number;
  positive: number | null;
  negative: number | null;
  sent_n: number;
};

/** Per brand × product × engine sums for the given runs; pool them with `shares`. */
export async function competitionCells(runIds: number[], f: Filters) {
  if (runIds.length === 0) return { cells: [] as Cell[], answers: [] as { product: string; engine_code: string; n: number }[] };
  const s = sql();
  const from = s`
    from responses r
    join prompts p on p.id = r.prompt_id
    join engines e on e.code = r.engine_code
    join analyses a on a.response_id = r.id`;
  // Brand questions always name us first, so they are left out of every share (as in the GEO Score).
  const cond = s`where r.run_id = any(${runIds}) and r.status = 'ok' and not ${s.unsafe(BRAND_SQL)} ${where(f)}`;
  const [mentions, cites, answers] = await Promise.all([
    s`
      select b.id as brand_id, p.product_group as product, r.engine_code,
             sum(1.0 / m.pos)::float as w, count(*)::int as mentions,
             count(*) filter (where m.pos = 1)::int as first, sum(m.pos)::float as pos_sum,
             count(m.sent)::int as sent_n,
             count(*) filter (where m.sent > 0)::int as sent_pos,
             count(*) filter (where m.sent < 0)::int as sent_neg
      ${from}
      cross join lateral (
        select (x->>'brand_id')::int as brand_id, min((x->>'position')::int) as pos,
               -- brand sentiment comes only from the LLM analyzer; the rule analyzer writes none
               case when a.analyzer = 'rule' then null
                    else coalesce(max((x->>'sentiment')::float),
                                  case when bool_or((x->>'brand_id')::int = (select id from brands where project_id = ${PROJECT_ID} and is_own limit 1))
                                       then a.sentiment::float end) end as sent
        from jsonb_array_elements(a.brands) x group by 1
      ) m
      join brands b on b.id = m.brand_id
      ${cond}
      group by b.id, p.product_group, r.engine_code`,
    s`
      select b.id as brand_id, p.product_group as product, r.engine_code, count(distinct r.id)::int as cited
      ${from}
      cross join lateral jsonb_array_elements(r.citations) c
      join brands b on b.project_id = ${PROJECT_ID} and exists (
        select 1 from unnest(b.domains) d
        where lower(c->>'domain') = lower(d) or lower(c->>'domain') like '%.' || lower(d))
      ${cond}
      group by b.id, p.product_group, r.engine_code`,
    s`select p.product_group as product, r.engine_code, count(*)::int as n ${from} ${cond} group by 1, 2`,
  ]);
  const brands = await s`select id, name, is_own from brands where project_id = ${PROJECT_ID}`;
  const info = new Map(brands.map((b) => [b.id as number, b]));
  const key = (b: number, p: string, e: string) => `${b}|${p}|${e}`;
  const out = new Map<string, Cell>();
  const get = (brand_id: number, product: string, engine_code: string) => {
    const k = key(brand_id, product, engine_code);
    let c = out.get(k);
    if (!c) {
      const b = info.get(brand_id);
      c = {
        brand_id, product, engine_code, name: b?.name ?? `#${brand_id}`, is_own: Boolean(b?.is_own),
        w: 0, mentions: 0, first: 0, pos_sum: 0, cited: 0, sent_n: 0, sent_pos: 0, sent_neg: 0,
      };
      out.set(k, c);
    }
    return c;
  };
  for (const m of mentions) Object.assign(get(m.brand_id, m.product, m.engine_code), {
    w: m.w, mentions: m.mentions, first: m.first, pos_sum: m.pos_sum,
    sent_n: m.sent_n, sent_pos: m.sent_pos, sent_neg: m.sent_neg,
  });
  for (const c of cites) get(c.brand_id, c.product, c.engine_code).cited = c.cited;
  return {
    cells: [...out.values()],
    answers: answers as unknown as { product: string; engine_code: string; n: number }[],
  };
}

/** Pool cells into one share row per brand. `answers` is the answer count of the same scope. */
export function shares(cells: Cell[], answers: number): Share[] {
  const by = new Map<number, BrandRow>();
  for (const c of cells) {
    const r = by.get(c.brand_id) ?? { ...c, w: 0, mentions: 0, first: 0, pos_sum: 0, cited: 0, sent_n: 0, sent_pos: 0, sent_neg: 0 };
    r.w += c.w; r.mentions += c.mentions; r.first += c.first; r.pos_sum += c.pos_sum; r.cited += c.cited;
    r.sent_n += c.sent_n; r.sent_pos += c.sent_pos; r.sent_neg += c.sent_neg;
    by.set(c.brand_id, r);
  }
  const rows = [...by.values()];
  const W = rows.reduce((a, r) => a + r.w, 0) || 1;
  const M = rows.reduce((a, r) => a + r.mentions, 0) || 1;
  const C = rows.reduce((a, r) => a + r.cited, 0) || 1;
  return rows
    .map((r) => ({
      brand_id: r.brand_id, name: r.name, is_own: r.is_own,
      sov: r.w / W, sov_mention: r.mentions / M, sov_cited: r.cited / C,
      mention_rate: answers ? r.mentions / answers : 0,
      first_rate: r.mentions ? r.first / r.mentions : 0,
      avg_position: r.mentions ? r.pos_sum / r.mentions : null,
      cited: r.cited,
      positive: r.sent_n ? r.sent_pos / r.sent_n : null,
      negative: r.sent_n ? r.sent_neg / r.sent_n : null,
      sent_n: r.sent_n,
    }))
    .sort((a, b) => b.sov - a.sov || b.mention_rate - a.mention_rate);
}

export const total = (answers: { n: number }[]) => answers.reduce((a, x) => a + x.n, 0);

export type Mover = { tone: "up" | "down" | "new" | "info"; text: string; weight: number; href?: string };

/** FR-CMP-05 (light): the biggest changes against the previous period, worded for people. */
export function movers(
  cur: { cells: Cell[]; answers: { product: string; engine_code: string; n: number }[] },
  prev: { cells: Cell[]; answers: { product: string; engine_code: string; n: number }[] },
  engineLabel: (code: string) => string,
): Mover[] {
  const out: Mover[] = [];
  const pp = (x: number) => `${(Math.abs(x) * 100).toFixed(1)}%p`;
  const own = (rows: Share[]) => rows.find((r) => r.is_own);
  const scoped = (d: typeof cur, k: "product" | "engine_code", v: string) =>
    shares(d.cells.filter((c) => c[k] === v), total(d.answers.filter((a) => a[k] === v)));

  // Leader of the whole set.
  const all = shares(cur.cells, total(cur.answers)), allPrev = shares(prev.cells, total(prev.answers));
  if (all[0] && allPrev[0] && all[0].brand_id !== allPrev[0].brand_id)
    out.push({ tone: all[0].is_own ? "up" : "down", weight: 1, text: `SOV 1위가 ${allPrev[0].name}에서 ${all[0].name}(으)로 바뀜` });

  // Products: own SOV change, with the competitor that moved most the other way.
  const products = [...new Set(cur.answers.map((a) => a.product))];
  for (const p of products) {
    const a = scoped(cur, "product", p), b = scoped(prev, "product", p);
    if (b.length === 0) continue;
    const o = own(a)?.sov ?? 0, ob = own(b)?.sov ?? 0, d = o - ob;
    if (Math.abs(d) >= 0.03) {
      const rival = a
        .filter((r) => !r.is_own)
        .map((r) => ({ r, d: r.sov - (b.find((x) => x.brand_id === r.brand_id)?.sov ?? 0) }))
        .sort((x, y) => (d < 0 ? y.d - x.d : x.d - y.d))[0];
      const tail = rival && (d < 0 ? rival.d > 0.01 : rival.d < -0.01) ? ` · ${rival.r.name} ${d < 0 ? "상승" : "하락"}` : "";
      out.push({ tone: d > 0 ? "up" : "down", weight: Math.abs(d) * 10, text: `${p} 질문 자사 SOV ${pp(d)} ${d > 0 ? "상승" : "하락"}${tail}` });
    }
    const pa = own(a)?.avg_position, pb = own(b)?.avg_position;
    if (pa && pb && Math.abs(pa - pb) >= 0.5)
      out.push({ tone: pa < pb ? "up" : "down", weight: Math.abs(pa - pb) / 2, text: `${p} 질문 자사 평균 순위 ${pb.toFixed(1)}위 → ${pa.toFixed(1)}위` });
    // Competitors that were absent before (FR-CMP-05).
    for (const r of a)
      if (!r.is_own && r.mention_rate >= 0.1 && !b.some((x) => x.brand_id === r.brand_id && x.mention_rate > 0))
        out.push({ tone: "new", weight: r.mention_rate * 5, text: `${r.name}, ${p} 질문에 새로 등장 (언급률 ${(r.mention_rate * 100).toFixed(0)}%)` });
  }

  // Engines: own citations.
  for (const e of [...new Set(cur.answers.map((a) => a.engine_code))]) {
    const a = own(scoped(cur, "engine_code", e)), b = own(scoped(prev, "engine_code", e));
    const na = total(cur.answers.filter((x) => x.engine_code === e)), nb = total(prev.answers.filter((x) => x.engine_code === e));
    if (!nb || !na) continue;
    const ra = (a?.cited ?? 0) / na, rb = (b?.cited ?? 0) / nb;
    if (Math.abs(ra - rb) >= 0.05 && (rb === 0 || ra / rb >= 1.5 || ra / rb <= 0.67))
      out.push({
        tone: ra > rb ? "up" : "down", weight: Math.abs(ra - rb) * 8,
        text: rb === 0 ? `${engineLabel(e)}에서 자사 인용 시작 (${(ra * 100).toFixed(0)}%)`
          : `${engineLabel(e)} 자사 인용 ${(rb * 100).toFixed(0)}% → ${(ra * 100).toFixed(0)}%${ra / rb >= 2 ? ` (${(ra / rb).toFixed(1)}배)` : ""}`,
      });
  }
  return out.sort((x, y) => y.weight - x.weight);
}

/** Share of voice of every brand in each run, for the trend. Same three bases as `shares`. */
export async function shareTrend(runIds: number[], f: Filters) {
  if (runIds.length === 0) return [];
  const s = sql();
  const from = s`
    from responses r
    join prompts p on p.id = r.prompt_id
    join engines e on e.code = r.engine_code
    join analyses a on a.response_id = r.id`;
  const cond = s`where r.run_id = any(${runIds}) and r.status = 'ok' and not ${s.unsafe(BRAND_SQL)} ${where(f)}`;
  const [mentions, cites] = await Promise.all([
    s`select r.run_id, m.brand_id, sum(1.0 / m.pos)::float as w, count(*)::int as mentions ${from}
      cross join lateral (
        select (x->>'brand_id')::int as brand_id, min((x->>'position')::int) as pos from jsonb_array_elements(a.brands) x group by 1
      ) m ${cond} group by 1, 2`,
    s`select r.run_id, b.id as brand_id, count(distinct r.id)::int as cited ${from}
      cross join lateral jsonb_array_elements(r.citations) c
      join brands b on b.project_id = ${PROJECT_ID} and exists (
        select 1 from unnest(b.domains) d
        where lower(c->>'domain') = lower(d) or lower(c->>'domain') like '%.' || lower(d))
      ${cond} group by 1, 2`,
  ]);
  return runIds.map((run) => {
    const ms = mentions.filter((m) => m.run_id === run), cs = cites.filter((c) => c.run_id === run);
    const W = ms.reduce((a, m) => a + m.w, 0), M = ms.reduce((a, m) => a + m.mentions, 0), C = cs.reduce((a, c) => a + c.cited, 0);
    const of = (id: number) => {
      const m = ms.find((x) => x.brand_id === id), c = cs.find((x) => x.brand_id === id);
      return { sov: W ? (m?.w ?? 0) / W : null, sov_mention: M ? (m?.mentions ?? 0) / M : null, sov_cited: C ? (c?.cited ?? 0) / C : null };
    };
    return { run, of };
  });
}

/** Brand colors by id and by name, from all brands so that a filter never repaints them. */
export async function brandPalette() {
  const rows = await sql()`select id as brand_id, name, is_own from brands where project_id = ${PROJECT_ID}`;
  const byId = brandColors(rows as unknown as { brand_id: number; is_own: boolean }[]);
  return { byId, byName: new Map(rows.map((r) => [r.name as string, byId.get(r.brand_id) ?? OTHER])) };
}
