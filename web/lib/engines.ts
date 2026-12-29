// Engine catalog: which engine + channel combinations have a collector (adapter).
// Keep in sync with worker/geo_worker/engines/__init__.py.

export type Channel = "api" | "browser";

// Selectable API models with list prices (USD per 1M tokens) and the per-call fees that apply
// with web search on. Check vendor pricing pages when prices change; any other model id can
// still be typed in by hand (its per-call cost is then entered manually).
export type ModelOption = { id: string; label: string; inPrice: number; outPrice: number; fee?: number };

// Typical answer with web search, used to turn token prices into a per-call estimate.
export const CALL_PROFILE: Record<string, { inTok: number; outTok: number; fee: number; basis: string }> = {
  chatgpt_api: { inTok: 6000, outTok: 1500, fee: 0.01, basis: "입력 6천·출력 1.5천 토큰 + 웹 검색 1회 $0.01" },
  gemini_api: { inTok: 2000, outTok: 1500, fee: 0, basis: "입력 2천·출력 1.5천 토큰, Google 검색은 하루 무료 한도 안 기준" },
  perplexity_api: { inTok: 500, outTok: 1000, fee: 0.005, basis: "입력 0.5천·출력 1천 토큰 + 요청 수수료(검색 맥락 low)" },
  claude_api: { inTok: 8000, outTok: 1500, fee: 0.02, basis: "입력 8천·출력 1.5천 토큰 + 웹 검색 2회 $0.02" },
};

export const MODELS: Record<string, ModelOption[]> = {
  chatgpt_api: [
    { id: "gpt-5.1", label: "GPT-5.1", inPrice: 1.25, outPrice: 10 },
    { id: "gpt-5", label: "GPT-5", inPrice: 1.25, outPrice: 10 },
    { id: "gpt-5-mini", label: "GPT-5 mini", inPrice: 0.25, outPrice: 2 },
    { id: "gpt-5-nano", label: "GPT-5 nano", inPrice: 0.05, outPrice: 0.4 },
  ],
  gemini_api: [
    { id: "gemini-3-pro-preview", label: "Gemini 3 Pro (preview)", inPrice: 2, outPrice: 12 },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", inPrice: 1.25, outPrice: 10 },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", inPrice: 0.3, outPrice: 2.5 },
    { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", inPrice: 0.1, outPrice: 0.4 },
  ],
  perplexity_api: [
    { id: "sonar", label: "Sonar", inPrice: 1, outPrice: 1, fee: 0.005 },
    { id: "sonar-pro", label: "Sonar Pro", inPrice: 3, outPrice: 15, fee: 0.006 },
    { id: "sonar-reasoning-pro", label: "Sonar Reasoning Pro", inPrice: 2, outPrice: 8, fee: 0.006 },
  ],
  claude_api: [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", inPrice: 4, outPrice: 20 },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", inPrice: 2, outPrice: 10 },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", inPrice: 0.1, outPrice: 0.5 },
  ],
};

/** Estimated USD per call for an adapter + model, or null when the model is not in the list. */
export function unitCostFor(adapter: string, model: string | null | undefined): number | null {
  const p = CALL_PROFILE[adapter];
  const m = MODELS[adapter]?.find((x) => x.id === model);
  if (!p || !m) return null;
  const usd = (p.inTok * m.inPrice + p.outTok * m.outPrice) / 1e6 + (m.fee ?? p.fee);
  return Math.round(usd * 1e4) / 1e4;
}

/** Web-screen providers. The admin picks a default (WEB_PROVIDER setting); an engine can use another.
 *  cost = USD per answer for each screen (adapter) the provider offers. */
export type Provider = {
  key: string;
  name: string;
  keys: string[];
  cost: Record<string, number>;
  site: string;
  billing: string;
  askMinutes?: number; // set when one question goes to all its engines at once: minutes per question, 3 at a time
  note: string;
};

export const PROVIDERS: Provider[] = [
  {
    key: "honeyb", name: "Honeyb", keys: ["HONEYB_API_KEY"], site: "https://www.honeyb.ai/platform/api",
    cost: {
      chatgpt_web: 0.0011, gemini_web: 0.0011, perplexity_web: 0.0055, google_aimode_web: 0.0011, google_aio_web: 0.0025,
      copilot_web: 0.0011, naver_briefing_web: 0.0011, naver_aimode_web: 0.0011,
    },
    billing: "선불, 최소 충전 $10", askMinutes: 5,
    note: "지원 엔진이 가장 많고 한국 기준으로 수집합니다. 질문끼리 영향을 주지 않도록 하나씩, 호출 제한에 맞춰 간격을 두고 보내므로 전체 수집에 2~3시간쯤 걸립니다.",
  },
  {
    key: "dataforseo", name: "DataForSEO", keys: ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"], site: "https://dataforseo.com",
    cost: { chatgpt_web: 0.004, gemini_web: 0.004, google_aio_web: 0.004, google_aimode_web: 0.004 },
    billing: "선불, 최소 충전 $50",
    note: "한국·한국어 기준으로 수집합니다. Perplexity·Copilot·네이버는 지원하지 않습니다.",
  },
  {
    key: "scraperapi", name: "ScraperAPI", keys: ["SCRAPERAPI_KEY"], site: "https://www.scraperapi.com",
    cost: { chatgpt_web: 0.0367, gemini_web: 0.0123, perplexity_web: 0.0123, google_aimode_web: 0.0123 },
    billing: "월 구독 $49부터",
    note: "Google AI Mode 외에는 국가를 지정할 수 없어 한국 화면과 다를 수 있습니다. AI 수집 기능은 베타입니다.",
  },
];

export const DEFAULT_PROVIDER = "honeyb";
export const providerOf = (key: string | null | undefined) => PROVIDERS.find((p) => p.key === key);
export const providersFor = (adapter: string) => PROVIDERS.filter((p) => adapter in p.cost);

export type Vendor = {
  key: string;
  name: string;
  api?: { adapter: string; defaultModel: string; unitCost: number; keys: string[] };
  browser?: { adapter: string }; // keys and price come from the provider
  note?: string; // why a channel is missing
};

export const VENDORS: Vendor[] = [
  {
    key: "chatgpt", name: "ChatGPT",
    api: { adapter: "chatgpt_api", defaultModel: "gpt-5-mini", unitCost: 0.015, keys: ["OPENAI_API_KEY"] },
    browser: { adapter: "chatgpt_web" },
  },
  {
    key: "gemini", name: "Gemini",
    api: { adapter: "gemini_api", defaultModel: "gemini-2.5-flash", unitCost: 0.005, keys: ["GEMINI_API_KEY"] },
    browser: { adapter: "gemini_web" },
  },
  {
    key: "claude", name: "Claude",
    api: { adapter: "claude_api", defaultModel: "claude-opus-5-5", unitCost: 0.06, keys: ["ANTHROPIC_API_KEY"] },
    note: "Claude 웹 화면(claude.ai)은 로그인이 필요하고 약관상 자동 수집이 제한되어 API로만 수집합니다.",
  },
  {
    key: "perplexity", name: "Perplexity",
    api: { adapter: "perplexity_api", defaultModel: "sonar", unitCost: 0.008, keys: ["PERPLEXITY_API_KEY"] },
    browser: { adapter: "perplexity_web" },
  },
  {
    key: "google_aio", name: "Google AI Overviews", browser: { adapter: "google_aio_web" },
    note: "공개 API가 없어 검색 결과 화면으로만 수집합니다.",
  },
  {
    key: "google_aimode", name: "Google AI Mode", browser: { adapter: "google_aimode_web" },
    note: "공개 API가 없어 검색 결과 화면으로만 수집합니다.",
  },
  {
    key: "copilot", name: "Microsoft Copilot", browser: { adapter: "copilot_web" },
    note: "소비자용 Copilot은 공개 API가 없어 화면으로만 수집합니다.",
  },
  {
    key: "naver_briefing", name: "네이버 AI 브리핑", browser: { adapter: "naver_briefing_web" },
    note: "공개 API가 없어 화면으로만 수집합니다. AI 브리핑이 뜨지 않는 질문은 수집 실패로 남을 수 있습니다.",
  },
  {
    key: "naver_aimode", name: "네이버 AI 모드", browser: { adapter: "naver_aimode_web" },
    note: "공개 API가 없어 화면으로만 수집합니다.",
  },
];

export type Adapter = { vendor: Vendor; channel: Channel; keys?: string[]; defaultModel?: string; unitCost?: number };
export const ADAPTERS: Record<string, Adapter> = Object.fromEntries(
  VENDORS.flatMap((v): [string, Adapter][] => [
    ...(v.api ? [[v.api.adapter, { vendor: v, channel: "api", ...v.api }] as [string, Adapter]] : []),
    ...(v.browser ? [[v.browser.adapter, { vendor: v, channel: "browser" }] as [string, Adapter]] : []),
  ]),
);

/** Screen names by adapter, for listing what a provider offers. */
export const screenName = (adapter: string) => ADAPTERS[adapter]?.vendor.name ?? adapter;

export type Route = { provider?: Provider; keys: string[]; cost?: number };
/** How an engine is collected: its keys and, for web screens, the provider and its price.
 *  null = cannot be collected (unknown adapter, or the provider does not offer this screen). */
export function routeOf(e: { adapter: string; provider?: string | null }, defaultProvider: string): Route | null {
  const a = ADAPTERS[e.adapter];
  if (!a) return null;
  if (a.channel === "api") return { keys: a.keys ?? [] };
  const provider = providerOf(e.provider || defaultProvider || DEFAULT_PROVIDER);
  const cost = provider?.cost[e.adapter];
  return provider && cost !== undefined ? { provider, keys: provider.keys, cost } : null;
}

// Settings that override an adapter's default model (see worker config).
export const MODEL_SETTING: Record<string, string> = {
  chatgpt_api: "OPENAI_MODEL",
  gemini_api: "GEMINI_MODEL",
  perplexity_api: "PERPLEXITY_MODEL",
  claude_api: "CLAUDE_ENGINE_MODEL",
};

export const CHANNEL_LABEL: Record<Channel, string> = { api: "API", browser: "웹 화면" };
