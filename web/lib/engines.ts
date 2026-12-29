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

export type Vendor = {
  key: string;
  name: string;
  api?: { adapter: string; defaultModel: string; unitCost: number; keys: string[] };
  browser?: { adapter: string; unitCost: number; keys: string[]; provider: string };
  note?: string; // why a channel is missing
};

const DFS = ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"];

export const VENDORS: Vendor[] = [
  {
    key: "chatgpt", name: "ChatGPT",
    api: { adapter: "chatgpt_api", defaultModel: "gpt-5-mini", unitCost: 0.015, keys: ["OPENAI_API_KEY"] },
    browser: { adapter: "chatgpt_web", unitCost: 0.004, keys: DFS, provider: "DataForSEO" },
  },
  {
    key: "gemini", name: "Gemini",
    api: { adapter: "gemini_api", defaultModel: "gemini-2.5-flash", unitCost: 0.005, keys: ["GEMINI_API_KEY"] },
    browser: { adapter: "gemini_web", unitCost: 0.004, keys: DFS, provider: "DataForSEO" },
  },
  {
    key: "claude", name: "Claude",
    api: { adapter: "claude_api", defaultModel: "claude-opus-5-5", unitCost: 0.06, keys: ["ANTHROPIC_API_KEY"] },
    note: "Claude 웹 화면(claude.ai)은 로그인이 필요하고 약관상 자동 수집이 제한되어 API로만 수집합니다.",
  },
  {
    key: "perplexity", name: "Perplexity",
    api: { adapter: "perplexity_api", defaultModel: "sonar", unitCost: 0.008, keys: ["PERPLEXITY_API_KEY"] },
    browser: { adapter: "perplexity_web", unitCost: 0.0123, keys: ["SCRAPERAPI_KEY"], provider: "ScraperAPI" },
    note: "웹 화면 수집에는 국가 지정 기능이 없어 한국 화면과 다를 수 있습니다.",
  },
  {
    key: "google_aio", name: "Google AI Overviews",
    browser: { adapter: "google_aio_web", unitCost: 0.004, keys: DFS, provider: "DataForSEO" },
    note: "공개 API가 없어 검색 결과 화면으로만 수집합니다.",
  },
  {
    key: "google_aimode", name: "Google AI Mode",
    browser: { adapter: "google_aimode_web", unitCost: 0.004, keys: DFS, provider: "DataForSEO" },
    note: "공개 API가 없어 검색 결과 화면으로만 수집합니다.",
  },
  {
    key: "copilot", name: "Microsoft Copilot",
    note: "소비자용 Copilot은 공개 API가 없고 수집 대행도 지원하지 않아 아직 추가할 수 없습니다.",
  },
];

export const ADAPTERS: Record<string, { vendor: Vendor; channel: Channel; keys: string[]; defaultModel?: string; unitCost: number }> =
  Object.fromEntries(
    VENDORS.flatMap((v) => [
      ...(v.api ? [[v.api.adapter, { vendor: v, channel: "api" as Channel, keys: v.api.keys, defaultModel: v.api.defaultModel, unitCost: v.api.unitCost }]] : []),
      ...(v.browser ? [[v.browser.adapter, { vendor: v, channel: "browser" as Channel, keys: v.browser.keys, unitCost: v.browser.unitCost }]] : []),
    ]),
  );

// Settings that override an adapter's default model (see worker config).
export const MODEL_SETTING: Record<string, string> = {
  chatgpt_api: "OPENAI_MODEL",
  gemini_api: "GEMINI_MODEL",
  perplexity_api: "PERPLEXITY_MODEL",
  claude_api: "CLAUDE_ENGINE_MODEL",
};

export const CHANNEL_LABEL: Record<Channel, string> = { api: "API", browser: "웹 화면" };
