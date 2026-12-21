// Prompt classification: product groups and question types (requirements FR-PRM-02, v0.11).
// Both are fixed lists chosen in the prompt form; the order here is the display order.

export const PRODUCT_GROUPS = [
  { value: "주식", hint: "국내주식, 해외주식, 소수점 투자" },
  { value: "계좌", hint: "위탁·비대면 계좌, CMA" },
  { value: "절세·연금", hint: "ISA, 연금저축, IRP, 퇴직연금" },
  { value: "펀드·ETF", hint: "공모펀드, ETF, ETN" },
  { value: "채권·단기", hint: "채권, 발행어음, RP" },
  { value: "파생결합", hint: "ELS, DLS, ELB" },
  { value: "공모주", hint: "공모주 청약" },
  { value: "신용·선물옵션", hint: "신용·주식담보대출, 선물·옵션" },
  { value: "자산관리", hint: "랩어카운트, 일임·자문" },
  { value: "상품 무관", hint: "회사 평판, 앱·MTS, 일반 투자 정보" },
] as const;

/** Questions that name our own brand. They always mention us, so they are kept out of the
 *  visibility, citation and competition parts of the GEO Score and only count for perception. */
export const BRAND_INTENT = "브랜드 직접 질의";

export const INTENTS = [
  { value: BRAND_INTENT, hint: "자사 이름이 들어간 질문. 예: 한국투자증권 해외주식 수수료 얼마야?" },
  { value: "상품 탐색", hint: "어떤 상품을 고를지. 예: RP 상품 이율 좋은 곳" },
  { value: "증권사·상품 비교", hint: "어느 증권사가 좋은지. 예: ISA 어느 증권사에서 만들어?" },
  { value: "수수료·혜택", hint: "수수료·금리·이벤트. 예: 해외주식 수수료 싼 증권사" },
  { value: "계좌개설·가입 방법", hint: "가입·이용 절차. 예: 미국 국채 직접 사는 방법" },
  { value: "투자 정보·교육", hint: "일반 투자 지식. 예: ELB와 ELS 차이" },
] as const;

export const GROUP_VALUES: string[] = PRODUCT_GROUPS.map((g) => g.value);
export const INTENT_VALUES: string[] = INTENTS.map((i) => i.value);
export const DEFAULT_GROUP = "상품 무관";
export const DEFAULT_INTENT = "증권사·상품 비교";

/** Sort key that follows the list order; unknown (old) values go last. */
export const groupOrder = (v: string) => (GROUP_VALUES.includes(v) ? GROUP_VALUES.indexOf(v) : 99);
export const intentOrder = (v: string) => (INTENT_VALUES.includes(v) ? INTENT_VALUES.indexOf(v) : 99);

/** SQL condition text (alias p = prompts) for brand questions. '브랜드' is the pre-v0.11 value. */
export const BRAND_SQL = `p.intent in ('${BRAND_INTENT}', '브랜드')`;

/**
 * One-time move from the first classification (6 groups, 4 types) to this one.
 * Seed prompts get a hand-picked class; anything else is mapped by its old value.
 * Each statement only matches old values, so running it again changes nothing.
 */
export const TAXONOMY_MIGRATION = `
with m(text, g, i) as (values
  ('해외주식 수수료 싼 증권사 추천해줘', '주식', '수수료·혜택'),
  ('미국 주식 처음 시작하려는데 어느 증권사가 좋아?', '주식', '증권사·상품 비교'),
  ('국내주식 거래 수수료 무료 이벤트 하는 증권사 알려줘', '주식', '수수료·혜택'),
  ('소수점 투자 가능한 증권사 비교해줘', '주식', '증권사·상품 비교'),
  ('주식 앱 추천해줘 초보자용', '상품 무관', '증권사·상품 비교'),
  ('비대면 증권 계좌 개설 혜택 좋은 곳은?', '계좌', '수수료·혜택'),
  ('CMA 통장 금리 높은 증권사 어디야?', '계좌', '수수료·혜택'),
  ('중개형 ISA 계좌 어느 증권사에서 만드는 게 좋아?', '절세·연금', '증권사·상품 비교'),
  ('ISA 계좌 장점과 가입 방법 알려줘', '절세·연금', '계좌개설·가입 방법'),
  ('연금저축펀드 계좌 증권사 추천', '절세·연금', '증권사·상품 비교'),
  ('IRP 계좌 수수료 없는 증권사', '절세·연금', '수수료·혜택'),
  ('연금저축과 IRP 차이가 뭐야?', '절세·연금', '상품 탐색'),
  ('랩어카운트 추천해줘', '자산관리', '상품 탐색'),
  ('ETF 투자하기 좋은 증권사는?', '펀드·ETF', '증권사·상품 비교'),
  ('미국 S&P500 ETF 어떻게 사? 어느 증권사가 편해?', '펀드·ETF', '계좌개설·가입 방법'),
  ('펀드 수수료 낮은 증권사 알려줘', '펀드·ETF', '수수료·혜택'),
  ('발행어음 금리 높은 증권사 비교', '채권·단기', '수수료·혜택'),
  ('개인이 채권 투자하려면 어느 증권사가 좋아?', '채권·단기', '증권사·상품 비교'),
  ('미국 국채 직접 사는 방법과 증권사 추천', '채권·단기', '계좌개설·가입 방법'),
  ('RP 상품 이율 좋은 곳', '채권·단기', '상품 탐색'),
  ('ELS 가입하기 좋은 증권사와 주의할 점', '파생결합', '증권사·상품 비교'),
  ('ELB와 ELS 차이 알려줘', '파생결합', '투자 정보·교육'),
  ('공모주 청약 많이 하는 증권사 어디야?', '공모주', '증권사·상품 비교'),
  ('공모주 청약 계좌 여러 개 만들 증권사 추천', '공모주', '증권사·상품 비교'),
  ('주식담보대출 금리 낮은 증권사', '신용·선물옵션', '수수료·혜택'),
  ('선물옵션 거래하기 좋은 증권사', '신용·선물옵션', '증권사·상품 비교'),
  ('한국투자증권 해외주식 수수료 얼마야?', '주식', '${BRAND_INTENT}'),
  ('한국투자증권 뱅키스 계좌 장단점', '계좌', '${BRAND_INTENT}'),
  ('한국투자증권 어때? 믿을 만해?', '상품 무관', '${BRAND_INTENT}'),
  ('한국투자증권과 미래에셋증권 비교해줘', '상품 무관', '${BRAND_INTENT}'),
  ('배당주 투자 초보 가이드', '주식', '투자 정보·교육'),
  ('20대 사회초년생 재테크 순서', '상품 무관', '투자 정보·교육'),
  ('퇴직연금 DC형 운용 방법', '절세·연금', '투자 정보·교육'),
  ('달러 투자 방법 비교', '상품 무관', '투자 정보·교육'),
  ('레버리지 ETF 위험성', '펀드·ETF', '투자 정보·교육'),
  ('증권사 MTS 앱 순위', '상품 무관', '증권사·상품 비교')
)
update prompts p set product_group = m.g, intent = m.i
from m
where p.text = m.text
  and p.product_group in ('주식 거래','계좌·자산관리','채권·단기상품','파생결합·구조화','해외주식','기타')
  and p.intent in ('브랜드','비교·추천','정보','방법');
update prompts set product_group = case product_group
    when '주식 거래' then '주식' when '해외주식' then '주식' when '계좌·자산관리' then '계좌'
    when '채권·단기상품' then '채권·단기' when '파생결합·구조화' then '파생결합' else '상품 무관' end
  where product_group in ('주식 거래','계좌·자산관리','채권·단기상품','파생결합·구조화','해외주식','기타');
update prompts set intent = case intent
    when '브랜드' then '${BRAND_INTENT}' when '비교·추천' then '증권사·상품 비교'
    when '정보' then '투자 정보·교육' else '계좌개설·가입 방법' end
  where intent in ('브랜드','비교·추천','정보','방법');
update prompts p set intent = '${BRAND_INTENT}'
  where p.intent <> '${BRAND_INTENT}' and exists (
    select 1 from brands b, unnest(array[b.name, coalesce(b.name_en, '')] || b.aliases || b.variants) t
    where b.project_id = p.project_id and b.is_own and length(t) >= 2 and p.text ilike '%' || t || '%');
alter table prompts alter column product_group set default '${DEFAULT_GROUP}';
alter table prompts alter column intent set default '${DEFAULT_INTENT}';
`;

/** Every way our own brand can be written (FR-SET-02), for spotting brand questions. */
export function brandTerms(b: { name: string; name_en?: string | null; aliases?: string[] | null; variants?: string[] | null }) {
  return [b.name, b.name_en ?? "", ...(b.aliases ?? []), ...(b.variants ?? [])].map((t) => t.trim()).filter((t) => t.length >= 2);
}

export const namesBrand = (text: string, terms: string[]) => {
  const lower = text.toLowerCase();
  return terms.some((t) => lower.includes(t.toLowerCase()));
};
