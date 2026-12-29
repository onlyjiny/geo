// Live metrics for filtered views (dashboard, GEO Score, sources, opportunities).
// The scoring mirrors worker/geo_worker/score.py so that, with no filter, the numbers
// equal the stored run_metrics of the latest official run.
import { connection } from "next/server";
import { sql } from "./db";
import { BRAND_SQL } from "./taxonomy";

export const PROJECT_ID = 1;

/* ---------------------------------------------------------------- filters */

export const PERIODS = [
  { value: "latest", label: "최근 공식 수집" },
  { value: "7", label: "최근 7일" },
  { value: "30", label: "최근 30일" },
  { value: "90", label: "최근 90일" },
] as const;

export type Filters = { period: string; engine: string; channel: string; product: string };
type Raw = Record<string, string | string[] | undefined>;

export function parseFilters(sp: Raw): Filters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined)) ?? "";
  const period = PERIODS.some((p) => p.value === one("period")) ? one("period") : "latest";
  const channel = ["api", "browser"].includes(one("channel")) ? one("channel") : "";
  return { period, engine: one("engine"), channel, product: one("product") };
}

/** Query string that keeps the current filters (for links between filtered pages). */
export function filterQS(f: Filters, extra: Record<string, string> = {}) {
  const q = new URLSearchParams();
  if (f.period !== "latest") q.set("period", f.period);
  if (f.engine) q.set("engine", f.engine);
  if (f.channel) q.set("channel", f.channel);
  if (f.product) q.set("product", f.product);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const isFiltered = (f: Filters) => Boolean(f.engine || f.channel || f.product);

export function describe(f: Filters, engines: { code: string; label: string }[]) {
  const parts = [];
  if (f.engine) parts.push(engines.find((e) => e.code === f.engine)?.label ?? f.engine);
  if (f.channel) parts.push(f.channel === "api" ? "API 채널" : "화면 채널");
  if (f.product) parts.push(`상품: ${f.product}`);
  return parts.join(" · ");
}

/** Options for the filter bar. */
export async function filterOptions() {
  await connection();
  const engines = await sql()`
    select code, label, channel from engines
    where code in (select distinct engine_code from responses) or active
    order by sort_order, code`;
  const products = await sql()`
    select distinct product_group from prompts where project_id = ${PROJECT_ID} and deleted_at is null order by 1`;
  return {
    engines: engines.map((e) => ({ code: e.code as string, label: e.label as string, channel: e.channel as string })),
    products: products.map((p) => p.product_group as string),
  };
}

/** SQL condition for engine / channel / product (responses r, prompts p, engines e). */
export function where(f: Filters) {
  const s = sql();
  return s`
    ${f.engine ? s`and r.engine_code = ${f.engine}` : s``}
    ${f.channel ? s`and e.channel = ${f.channel}` : s``}
    ${f.product ? s`and p.product_group = ${f.product}` : s``}`;
}

/* ------------------------------------------------------------------ runs */

export type RunRef = { id: number; finished_at: string };
export type Window = { current: RunRef[]; previous: RunRef[]; trend: RunRef[]; label: string };

/** Official runs in the selected period, the period before it, and the last 12 for the trend. */
export async function runWindow(f: Filters): Promise<Window> {
  await connection();
  const runs = (await sql()`
    select id, finished_at from runs
    where project_id = ${PROJECT_ID} and official and status = 'done'
    order by finished_at desc limit 200`) as unknown as RunRef[];
  const trend = runs.slice(0, 12).reverse();
  if (f.period === "latest") {
    return {
      current: runs.slice(0, 1),
      previous: runs.slice(1, 2),
      trend,
      label: runs[0] ? `공식 수집 #${runs[0].id}` : "",
    };
  }
  const days = Number(f.period);
  const now = Date.now();
  const age = (r: RunRef) => (now - new Date(r.finished_at).getTime()) / 86_400_000;
  const current = runs.filter((r) => age(r) < days);
  const previous = runs.filter((r) => age(r) >= days && age(r) < 2 * days);
  return { current, previous, trend, label: `최근 ${days}일 공식 수집 ${current.length}회` };
}

export const ids = (runs: RunRef[]) => runs.map((r) => r.id);

/* ----------------------------------------------------------- aggregation */

/** Additive sums for one (run, engine, product) cell; any set of cells can be pooled. */
export type Agg = {
  run_id: number;
  engine_code: string;
  engine: string; // ChatGPT, Gemini, … (one engine may have an API and a web-screen channel)
  product: string;
  n: number;
  failed: number;
  wsum: number;
  wmention: number;
  mentioned: number;
  cited: number;
  own_w: number;
  all_w: number;
  pos_sum: number;
  pos_n: number;
  sent_sum: number;
  sent_n: number;
  risk_sum: number;
  n_all: number; // answers including brand questions (perception)
  bq_n: number; // brand questions only
  bq_mentioned: number;
  bq_cited: number;
  bq_sent_sum: number;
  bq_sent_n: number;
  bq_risk_sum: number;
  readiness: number | null; // site audit readiness the run was scored with (null = none)
};

export async function aggregates(runIds: number[], f: Filters): Promise<Agg[]> {
  if (runIds.length === 0) return [];
  const rows = await sql()`
    with own as (select id from brands where project_id = ${PROJECT_ID} and is_own limit 1),
    base as (
      select r.run_id, r.engine_code, e.engine, p.product_group as product, p.importance::float as imp,
             (r.status = 'ok' and a.response_id is not null) as ok, r.status = 'error' as failed,
             a.own_mentioned, a.own_cited, a.own_position, a.sentiment::float as sentiment, a.risk_level,
             w.own_w, w.all_w, coalesce(${sql().unsafe(BRAND_SQL)}, false) as bq
      from responses r
      join prompts p on p.id = r.prompt_id
      join engines e on e.code = r.engine_code
      left join analyses a on a.response_id = r.id
      left join lateral (
        select coalesce(sum(1.0 / (b->>'position')::float) filter (where (b->>'brand_id')::int = (select id from own)), 0) as own_w,
               coalesce(sum(1.0 / (b->>'position')::float), 0) as all_w
        from jsonb_array_elements(coalesce(a.brands, '[]')) b
      ) w on true
      where r.run_id = any(${runIds}) ${where(f)}
    )
    select run_id, engine_code, engine, product,
      count(*) filter (where ok and not bq)::int as n,
      count(*) filter (where failed)::int as failed,
      coalesce(sum(imp) filter (where ok and not bq), 0)::float as wsum,
      coalesce(sum(imp) filter (where ok and not bq and own_mentioned), 0)::float as wmention,
      count(*) filter (where ok and not bq and own_mentioned)::int as mentioned,
      count(*) filter (where ok and not bq and own_cited)::int as cited,
      coalesce(sum(own_w) filter (where ok and not bq), 0)::float as own_w,
      coalesce(sum(all_w) filter (where ok and not bq), 0)::float as all_w,
      coalesce(sum(own_position) filter (where ok and not bq), 0)::float as pos_sum,
      count(own_position) filter (where ok and not bq)::int as pos_n,
      -- perception uses every answer, brand questions included
      coalesce(sum(sentiment) filter (where ok), 0)::float as sent_sum,
      count(sentiment) filter (where ok)::int as sent_n,
      coalesce(sum(case risk_level when 'risk' then 2 when 'caution' then 1 else 0 end) filter (where ok), 0)::float as risk_sum,
      count(*) filter (where ok)::int as n_all,
      count(*) filter (where ok and bq)::int as bq_n,
      count(*) filter (where ok and bq and own_mentioned)::int as bq_mentioned,
      count(*) filter (where ok and bq and own_cited)::int as bq_cited,
      coalesce(sum(sentiment) filter (where ok and bq), 0)::float as bq_sent_sum,
      count(sentiment) filter (where ok and bq)::int as bq_sent_n,
      coalesce(sum(case risk_level when 'risk' then 2 when 'caution' then 1 else 0 end) filter (where ok and bq), 0)::float as bq_risk_sum,
      (select m.readiness::float from run_metrics m where m.run_id = base.run_id and m.engine_code = 'all') as readiness
    from base group by run_id, engine_code, engine, product`;
  return rows as unknown as Agg[];
}

export const WEIGHTS = { visibility: 30, citation: 20, competitive: 20, perception: 10 } as const;
export type Part = keyof typeof WEIGHTS;
export const READINESS_WEIGHT = 20;

export type Metrics = {
  n: number;
  failed: number;
  failRate: number;
  mention_rate: number;
  citation_rate: number;
  sov: number;
  avg_position: number | null;
  rank_score: number;
  sentiment: number | null;
  risk_rate: number;
  engines_total: number;
  engines_with: number;
  engine_coverage: number;
  visibility: number;
  citation: number;
  competitive: number;
  perception: number;
  /** Site audit readiness (0–100) when every pooled run was scored with one; else null (80-point rescale). */
  readiness: number | null;
  geo_score: number;
  /** Brand questions, shown apart (they only feed perception). Null when there are none. */
  brand: { n: number; mention_rate: number; citation_rate: number; sentiment: number | null; risk_rate: number } | null;
};

/** Pool cells and score them (same formulas as score.py). Null when there is no answer. */
export function score(cells: Agg[]): Metrics | null {
  const s = {
    n: 0, failed: 0, wsum: 0, wmention: 0, cited: 0, own_w: 0, all_w: 0, pos_sum: 0, pos_n: 0, sent_sum: 0, sent_n: 0, risk_sum: 0,
    n_all: 0, bq_n: 0, bq_mentioned: 0, bq_cited: 0, bq_sent_sum: 0, bq_sent_n: 0, bq_risk_sum: 0,
  };
  const engines = new Set<string>(), withMention = new Set<string>();
  const runReadiness = new Map<number, number | null>();
  for (const c of cells) {
    runReadiness.set(c.run_id, c.readiness === null || c.readiness === undefined ? null : Number(c.readiness));
    for (const k of Object.keys(s) as (keyof typeof s)[]) s[k] += Number(c[k]);
    if (c.n_all > 0) engines.add(c.engine);
    if (c.mentioned > 0) withMention.add(c.engine);
  }
  if (s.n_all === 0) return null;
  const mention = s.wmention / (s.wsum || 1);
  const cited = s.cited / (s.n || 1);
  const sov = s.all_w ? s.own_w / s.all_w : 0;
  const avgPos = s.pos_n ? s.pos_sum / s.pos_n : null;
  const sentiment = s.sent_n ? s.sent_sum / s.sent_n : null;
  const risk = s.risk_sum / s.n_all;
  const coverage = engines.size ? withMention.size / engines.size : 0;
  const rank = avgPos ? Math.max(0, 1 - (avgPos - 1) / 5) : 0;
  const visibility = 100 * (0.8 * mention + 0.2 * coverage);
  const citation = 100 * cited;
  const competitive = 100 * (0.6 * sov + 0.4 * rank);
  const perception = 100 * (0.7 * (((sentiment ?? 0) + 1) / 2) + 0.3 * (1 - Math.min(1, risk)));
  const parts = { visibility, citation, competitive, perception };
  const rs = [...runReadiness.values()];
  const readiness = rs.length && rs.every((r) => r !== null) ? (rs as number[]).reduce((a, b) => a + b, 0) / rs.length : null;
  const geo = geoScore(parts, readiness);
  return {
    n: s.n,
    failed: s.failed,
    failRate: s.failed / (s.n_all + s.failed),
    mention_rate: mention,
    citation_rate: cited,
    sov,
    avg_position: avgPos,
    rank_score: rank,
    sentiment,
    risk_rate: risk,
    engines_total: engines.size,
    engines_with: withMention.size,
    engine_coverage: coverage,
    ...parts,
    readiness,
    geo_score: geo,
    brand: s.bq_n
      ? {
          n: s.bq_n,
          mention_rate: s.bq_mentioned / s.bq_n,
          citation_rate: s.bq_cited / s.bq_n,
          sentiment: s.bq_sent_n ? s.bq_sent_sum / s.bq_sent_n : null,
          risk_rate: s.bq_risk_sum / s.bq_n,
        }
      : null,
  };
}

/** GEO Score from the parts; same rule as score.py's geo_score(). */
export function geoScore(parts: Record<Part, number>, readiness: number | null): number {
  const total = (Object.keys(WEIGHTS) as Part[]).reduce((a, k) => a + parts[k] * WEIGHTS[k], 0);
  const w = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  return readiness === null ? total / w : (total + READINESS_WEIGHT * readiness) / (w + READINESS_WEIGHT);
}

/** FR-SCR-06: low confidence when the sample is small or many calls failed. */
export function confidence(m: Metrics | null): { low: boolean; reasons: string[] } {
  if (!m) return { low: true, reasons: ["응답 없음"] };
  const reasons = [];
  if (m.n < 30) reasons.push(`응답 ${m.n}건 (30건 미만)`);
  if (m.failRate > 0.2) reasons.push(`수집 실패 ${(m.failRate * 100).toFixed(0)}%`);
  return { low: reasons.length > 0, reasons };
}

export const pick = (cells: Agg[], runIds: number[]) => {
  const set = new Set(runIds);
  return cells.filter((c) => set.has(c.run_id));
};

/** Score per key (engine_code or product) over the given cells. */
export function scoreBy(cells: Agg[], key: "engine_code" | "product") {
  const groups = new Map<string, Agg[]>();
  for (const c of cells) groups.set(c[key], [...(groups.get(c[key]) ?? []), c]);
  return new Map([...groups].map(([k, g]) => [k, score(g)]));
}

/** Brand share of voice over the given runs and filters (brand questions excluded). */
export async function brandShare(runIds: number[], f: Filters, answers: number) {
  if (runIds.length === 0) return [];
  const rows = await sql()`
    select b.name, b.is_own, sum(1.0 / (x->>'position')::float)::float as w, count(*)::int as mentions,
           avg((x->>'position')::float)::float as avg_position
    from responses r
    join prompts p on p.id = r.prompt_id
    join engines e on e.code = r.engine_code
    join analyses a on a.response_id = r.id
    cross join lateral jsonb_array_elements(a.brands) x
    join brands b on b.id = (x->>'brand_id')::int
    where r.run_id = any(${runIds}) and r.status = 'ok' and not ${sql().unsafe(BRAND_SQL)} ${where(f)}
    group by b.id, b.name, b.is_own`;
  const total = rows.reduce((a, r) => a + Number(r.w), 0) || 1;
  return rows
    .map((r) => ({
      name: r.name as string,
      is_own: r.is_own as boolean,
      sov: Number(r.w) / total,
      mention_rate: answers ? Number(r.mentions) / answers : 0,
      avg_position: Number(r.avg_position),
    }))
    .sort((a, b) => b.sov - a.sov);
}

/* --------------------------------------------------- opportunity prompts */

export type Opportunity = {
  id: number;
  text: string;
  product: string;
  importance: number;
  n: number;
  own: number;
  cited: number;
  comp: number;
  competitors: string[];
  engines: string[]; // engines where competitors appear but we don't
};

/** FR-VIS-06: prompts where only competitors appear, and prompts where we appear but are not cited. */
export async function opportunities(runIds: number[], f: Filters) {
  if (runIds.length === 0) return { competitorOnly: [] as Opportunity[], uncited: [] as Opportunity[] };
  const base = sql()`
    from responses r
    join prompts p on p.id = r.prompt_id
    join engines e on e.code = r.engine_code
    join analyses a on a.response_id = r.id
    where r.run_id = any(${runIds}) and r.status = 'ok' and p.deleted_at is null ${where(f)}`;
  const perEngine = await sql()`
    select p.id, p.text, p.product_group as product, p.importance::float as importance, e.label,
           count(*)::int as n,
           count(*) filter (where a.own_mentioned)::int as own,
           count(*) filter (where a.own_cited)::int as cited,
           count(*) filter (where exists (
             select 1 from jsonb_array_elements(a.brands) x join brands b on b.id = (x->>'brand_id')::int
             where not b.is_own))::int as comp
    ${base}
    group by p.id, p.text, p.product_group, p.importance, e.label, e.sort_order
    order by e.sort_order`;
  const perBrand = await sql()`
    select p.id, b.name, count(*)::int as n
    from responses r
    join prompts p on p.id = r.prompt_id
    join engines e on e.code = r.engine_code
    join analyses a on a.response_id = r.id
    cross join lateral jsonb_array_elements(a.brands) x
    join brands b on b.id = (x->>'brand_id')::int and not b.is_own
    where r.run_id = any(${runIds}) and r.status = 'ok' and p.deleted_at is null ${where(f)}
    group by p.id, b.name order by n desc`;

  const byPrompt = new Map<number, Opportunity>();
  for (const r of perEngine) {
    const o: Opportunity = byPrompt.get(r.id) ?? {
      id: r.id, text: r.text, product: r.product, importance: r.importance,
      n: 0, own: 0, cited: 0, comp: 0, competitors: [], engines: [],
    };
    o.n += r.n; o.own += r.own; o.cited += r.cited; o.comp += r.comp;
    if (r.comp > 0 && r.own === 0) o.engines.push(r.label);
    byPrompt.set(r.id, o);
  }
  for (const b of perBrand) byPrompt.get(b.id)?.competitors.push(b.name);
  const list = [...byPrompt.values()];
  const competitorOnly = list
    .filter((o) => o.own === 0 && o.comp > 0)
    .sort((a, b) => b.importance * (b.comp / b.n) - a.importance * (a.comp / a.n) || b.comp - a.comp);
  const uncited = list
    .filter((o) => o.own > 0 && o.cited === 0)
    .sort((a, b) => b.importance * (b.own / b.n) - a.importance * (a.own / a.n) || b.own - a.own);
  return { competitorOnly, uncited };
}
