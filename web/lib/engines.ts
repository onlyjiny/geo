// Engine catalog: which engine + channel combinations have a collector (adapter).
// Keep in sync with worker/geo_worker/engines/__init__.py.

export type Channel = "api" | "browser";

export type Vendor = {
  key: string;
  name: string;
  api?: { adapter: string; defaultModel: string; unitCost: number; keys: string[] };
  browser?: { adapter: string; unitCost: number; keys: string[] };
  note?: string; // why a channel is missing
};

const DFS = ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"];

export const VENDORS: Vendor[] = [
  {
    key: "chatgpt", name: "ChatGPT",
    api: { adapter: "chatgpt_api", defaultModel: "gpt-5-mini", unitCost: 0.015, keys: ["OPENAI_API_KEY"] },
    browser: { adapter: "chatgpt_web", unitCost: 0.004, keys: DFS },
  },
  {
    key: "gemini", name: "Gemini",
    api: { adapter: "gemini_api", defaultModel: "gemini-2.5-flash", unitCost: 0.005, keys: ["GEMINI_API_KEY"] },
    browser: { adapter: "gemini_web", unitCost: 0.004, keys: DFS },
  },
  {
    key: "claude", name: "Claude",
    api: { adapter: "claude_api", defaultModel: "claude-opus-5-5", unitCost: 0.06, keys: ["ANTHROPIC_API_KEY"] },
    note: "Claude 웹 화면(claude.ai) 결과는 수집 대행이 지원하지 않아 API로만 수집합니다.",
  },
  {
    key: "perplexity", name: "Perplexity",
    api: { adapter: "perplexity_api", defaultModel: "sonar", unitCost: 0.008, keys: ["PERPLEXITY_API_KEY"] },
    note: "Perplexity 웹 화면 결과는 수집 대행(DataForSEO)이 지원하지 않아 API로만 수집합니다.",
  },
  {
    key: "google_aio", name: "Google AI Overviews",
    browser: { adapter: "google_aio_web", unitCost: 0.004, keys: DFS },
    note: "공개 API가 없어 검색 결과 화면으로만 수집합니다.",
  },
  {
    key: "google_aimode", name: "Google AI Mode",
    browser: { adapter: "google_aimode_web", unitCost: 0.004, keys: DFS },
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
