// Citation source analysis (FR-SRC-01..04).
import { sql } from "./db";
import { type Filters, PROJECT_ID, where } from "./metrics";

export const SOURCE_TYPES = ["자사", "경쟁사", "언론", "커뮤니티·블로그", "위키", "영상", "공공·협회", "금융 포털·비교", "기타"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

// Domain suffixes per type (FR-SRC-02). A domain matches when it equals the entry or ends with "." + entry.
const DICT: [SourceType, string[]][] = [
  ["언론", [
    "chosun.com", "joongang.co.kr", "joins.com", "donga.com", "hani.co.kr", "khan.co.kr", "hankyung.com", "mk.co.kr",
    "mt.co.kr", "edaily.co.kr", "yna.co.kr", "yonhapnews.co.kr", "sedaily.com", "fnnews.com", "asiae.co.kr",
    "heraldcorp.com", "etoday.co.kr", "newsis.com", "news1.kr", "newspim.com", "thebell.co.kr", "inews24.com",
    "kbs.co.kr", "mbc.co.kr", "sbs.co.kr", "jtbc.co.kr", "ytn.co.kr", "mbn.co.kr", "biz.chosun.com", "seoul.co.kr",
    "kmib.co.kr", "hankookilbo.com", "bizwatch.co.kr", "businesspost.co.kr", "ajunews.com", "dailian.co.kr",
    "zdnet.co.kr", "etnews.com", "bloomberg.com", "reuters.com", "wsj.com", "ft.com", "cnbc.com", "forbes.com",
    "news.naver.com", "n.news.naver.com", "v.daum.net",
  ]],
  ["커뮤니티·블로그", [
    "blog.naver.com", "m.blog.naver.com", "cafe.naver.com", "kin.naver.com", "post.naver.com", "tistory.com",
    "brunch.co.kr", "velog.io", "medium.com", "reddit.com", "quora.com", "dcinside.com", "clien.net", "ppomppu.co.kr",
    "fmkorea.com", "theqoo.net", "ruliweb.com", "mlbpark.donga.com", "blog.daum.net", "cafe.daum.net", "instiz.net",
    "bobaedream.co.kr", "threads.net", "x.com", "twitter.com", "facebook.com", "instagram.com",
  ]],
  ["위키", ["namu.wiki", "wikipedia.org", "wikiwand.com", "terms.naver.com", "dict.naver.com"]],
  ["영상", ["youtube.com", "youtu.be", "tv.naver.com", "tv.kakao.com"]],
  ["공공·협회", [
    "go.kr", "fss.or.kr", "kofia.or.kr", "krx.co.kr", "kdic.or.kr", "ksd.or.kr", "kcmi.re.kr", "bok.or.kr",
    "kif.re.kr", "seibro.or.kr", "dart.fss.or.kr", "kofiabond.or.kr", "fine.fss.or.kr",
  ]],
  ["금융 포털·비교", [
    "finance.naver.com", "m.stock.naver.com", "stock.naver.com", "finance.daum.net", "banksalad.com", "finda.co.kr",
    "toss.im", "tossinvest.com", "investing.com", "kr.investing.com", "finance.yahoo.com", "morningstar.com",
    "nerdwallet.com", "investopedia.com", "fnguide.com", "moneygeek.com",
  ]],
];

const matches = (domain: string, d: string) => domain === d || domain.endsWith("." + d);

export type BrandDomains = { name: string; is_own: boolean; domains: string[] };

export function classify(domain: string, brands: BrandDomains[]): { type: SourceType; brand?: string } {
  for (const b of brands) if (b.domains.some((d) => d && matches(domain, d.toLowerCase().replace(/^www\./, "")))) {
    return { type: b.is_own ? "자사" : "경쟁사", brand: b.name };
  }
  // Longest suffix wins (e.g. news.naver.com is press, blog.naver.com is community).
  let best: { type: SourceType; len: number } | null = null;
  for (const [type, list] of DICT) for (const d of list) {
    if (matches(domain, d) && (!best || d.length > best.len)) best = { type, len: d.length };
  }
  return { type: best?.type ?? "기타" };
}

export async function brandDomains(): Promise<BrandDomains[]> {
  const rows = await sql()`select name, is_own, domains from brands where project_id = ${PROJECT_ID}`;
  return rows as unknown as BrandDomains[];
}

/** One row per citation (normalized domain and page URL) with the answer's mention flags. */
function cites(runIds: number[], f: Filters) {
  const s = sql();
  return s`
    cites as (
      select r.id as rid, r.prompt_id, r.engine_code, a.own_mentioned,
             exists (select 1 from jsonb_array_elements(a.brands) x join brands b on b.id = (x->>'brand_id')::int
                     where not b.is_own) as comp,
             lower(regexp_replace(coalesce(nullif(c->>'domain', ''), substring(c->>'url' from '^[a-zA-Z]+://([^/:?#]+)'), ''),
                   '^www\\.', '')) as domain,
             regexp_replace(split_part(split_part(c->>'url', '#', 1), '?', 1), '/$', '') as page,
             c->>'title' as title
      from responses r
      join prompts p on p.id = r.prompt_id
      join engines e on e.code = r.engine_code
      join analyses a on a.response_id = r.id
      cross join lateral jsonb_array_elements(r.citations) c
      where r.run_id = any(${runIds}) and r.status = 'ok' ${where(f)}
    )`;
}

export type DomainRow = {
  domain: string;
  citations: number;
  answers: number;
  prompts: number;
  engines: number;
  comp_only: number; // answers where a competitor appears and we don't
  with_own: number; // answers where we appear
  type: SourceType;
  brand?: string;
};

export async function sourceStats(runIds: number[], f: Filters) {
  const brands = await brandDomains();
  if (runIds.length === 0) return { totalAnswers: 0, citedAnswers: 0, totalCitations: 0, domains: [] as DomainRow[], ownPages: [], brands };
  const s = sql();
  const [tot] = await s`
    select count(*)::int as answers, count(*) filter (where jsonb_array_length(r.citations) > 0)::int as cited,
           coalesce(sum(jsonb_array_length(r.citations)), 0)::int as citations
    from responses r join prompts p on p.id = r.prompt_id join engines e on e.code = r.engine_code
    where r.run_id = any(${runIds}) and r.status = 'ok' ${where(f)}`;
  const rows = await s`
    with ${cites(runIds, f)}
    select domain, count(*)::int as citations, count(distinct rid)::int as answers,
           count(distinct prompt_id)::int as prompts, count(distinct engine_code)::int as engines,
           count(distinct rid) filter (where comp and not own_mentioned)::int as comp_only,
           count(distinct rid) filter (where own_mentioned)::int as with_own
    from cites where domain <> '' group by domain order by answers desc, citations desc`;
  const domains = rows.map((r) => ({ ...(r as unknown as DomainRow), ...classify(r.domain, brands) }));

  const own = brands.filter((b) => b.is_own).flatMap((b) => b.domains.map((d) => d.toLowerCase().replace(/^www\./, ""))).filter(Boolean);
  const ownPages = own.length
    ? await s`
        with ${cites(runIds, f)}
        select page, max(title) as title, count(*)::int as citations, count(distinct prompt_id)::int as prompts,
               array_agg(distinct engine_code) as engines,
               (array_agg(distinct prompt_id))[1:5] as prompt_ids
        from cites
        where exists (select 1 from unnest(${own}::text[]) d where cites.domain = d or cites.domain like '%.' || d)
        group by page order by citations desc limit 100`
    : [];
  return {
    totalAnswers: tot.answers as number,
    citedAnswers: tot.cited as number,
    totalCitations: tot.citations as number,
    domains,
    ownPages: ownPages as unknown as { page: string; title: string | null; citations: number; prompts: number; engines: string[]; prompt_ids: number[] }[],
    brands,
  };
}

/** Citations per engine and source type (for the mix of each engine). */
export async function sourceMix(runIds: number[], f: Filters, brands: BrandDomains[]) {
  if (runIds.length === 0) return new Map<string, Map<SourceType, number>>();
  const rows = await sql()`
    with ${cites(runIds, f)}
    select engine_code, domain, count(*)::int as n from cites where domain <> '' group by 1, 2`;
  const out = new Map<string, Map<SourceType, number>>();
  for (const r of rows) {
    const { type } = classify(r.domain, brands);
    const m = out.get(r.engine_code) ?? new Map<SourceType, number>();
    m.set(type, (m.get(type) ?? 0) + r.n);
    out.set(r.engine_code, m);
  }
  return out;
}
