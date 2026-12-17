"""Official-API collectors: OpenAI, Gemini, Perplexity (raw HTTP), Claude (Anthropic SDK)."""
import httpx

from .. import config
from .base import SYSTEM_KO, EngineResult, cite, dedupe, searched

TIMEOUT = httpx.Timeout(180.0, connect=15.0)

# List prices per token (input, output); keep in step with MODELS in web/lib/engines.ts.
# Unknown models fall back to the default model's price.
OPENAI_PRICES = {
    "gpt-5.1": (1.25e-6, 10e-6), "gpt-5": (1.25e-6, 10e-6),
    "gpt-5-mini": (0.25e-6, 2e-6), "gpt-5-nano": (0.05e-6, 0.4e-6),
}
GEMINI_PRICES = {
    "gemini-3-pro-preview": (2e-6, 12e-6), "gemini-2.5-pro": (1.25e-6, 10e-6),
    "gemini-2.5-flash": (0.3e-6, 2.5e-6), "gemini-2.5-flash-lite": (0.1e-6, 0.4e-6),
}


def _price(table: dict, model: str, default: str) -> tuple[float, float]:
    if model in table:
        return table[model]
    dated = [k for k in table if model.startswith(k + "-")]  # e.g. gpt-5-mini-2025-08-07
    return table[max(dated, key=len)] if dated else table[default]


def openai_api(prompt: str, model: str | None = None) -> EngineResult:
    model = model or config.OPENAI_MODEL
    r = httpx.post(
        "https://api.openai.com/v1/responses",
        headers={"Authorization": f"Bearer {config.env('OPENAI_API_KEY')}"},
        json={
            "model": model,
            "tools": [{"type": "web_search", "user_location": {"type": "approximate", "country": "KR"}}],
            "instructions": SYSTEM_KO,
            "input": prompt,
        },
        timeout=TIMEOUT,
    )
    r.raise_for_status()
    data = r.json()
    texts, cites, queries = [], [], []
    for item in data.get("output", []):
        if item.get("type") == "web_search_call":
            q = (item.get("action") or {}).get("query")
            if q:
                queries.append(q)
            continue
        if item.get("type") != "message":
            continue
        for part in item.get("content", []):
            if part.get("type") == "output_text":
                texts.append(part.get("text", ""))
                for a in part.get("annotations", []):
                    if a.get("type") == "url_citation":
                        cites.append(cite(a.get("url"), a.get("title")))
    usage = data.get("usage") or {}
    pin, pout = _price(OPENAI_PRICES, model, "gpt-5-mini")
    cost = 0.01 * len(queries) + usage.get("input_tokens", 0) * pin + usage.get("output_tokens", 0) * pout
    return EngineResult("\n".join(texts), dedupe(cites), cost, {"id": data.get("id"), "usage": usage, "model": data.get("model") or model,
         **searched(queries, cites)})


def gemini_api(prompt: str, model: str | None = None) -> EngineResult:
    model = model or config.GEMINI_MODEL
    r = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": config.env("GEMINI_API_KEY") or ""},
        json={
            "systemInstruction": {"parts": [{"text": SYSTEM_KO}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "tools": [{"google_search": {}}],
        },
        timeout=TIMEOUT,
    )
    r.raise_for_status()
    data = r.json()
    cand = (data.get("candidates") or [{}])[0]
    text = "".join(p.get("text", "") for p in (cand.get("content") or {}).get("parts", []))
    meta = cand.get("groundingMetadata") or {}
    chunks = meta.get("groundingChunks", [])
    # Grounding URIs are redirect links; the title carries the source domain.
    cites = []
    for ch in chunks:
        web = ch.get("web") or {}
        c = cite(web.get("uri"), web.get("title"))
        if c and web.get("title") and "." in web["title"]:
            c["domain"] = web["title"].removeprefix("www.").lower()
        cites.append(c)
    usage = data.get("usageMetadata") or {}
    pin, pout = _price(GEMINI_PRICES, model, "gemini-2.5-flash")
    out_tok = usage.get("candidatesTokenCount", 0) + usage.get("thoughtsTokenCount", 0)
    cost = usage.get("promptTokenCount", 0) * pin + out_tok * pout
    return EngineResult(text, dedupe(cites), cost, {"usage": usage, "model": data.get("modelVersion") or model,
         **searched(meta.get("webSearchQueries") or [], cites)})


def perplexity_api(prompt: str, model: str | None = None) -> EngineResult:
    model = model or config.PERPLEXITY_MODEL
    r = httpx.post(
        "https://api.perplexity.ai/chat/completions",
        headers={"Authorization": f"Bearer {config.env('PERPLEXITY_API_KEY')}"},
        json={
            "model": model,
            "messages": [{"role": "system", "content": SYSTEM_KO}, {"role": "user", "content": prompt}],
        },
        timeout=TIMEOUT,
    )
    r.raise_for_status()
    data = r.json()
    text = data["choices"][0]["message"]["content"]
    results = data.get("search_results") or [{"url": u} for u in data.get("citations", [])]
    cites = dedupe([cite(s.get("url"), s.get("title")) for s in results])
    usage = data.get("usage") or {}
    cost = (usage.get("cost") or {}).get("total_cost") or 0.005 + usage.get("total_tokens", 0) * 1e-6
    return EngineResult(text, cites, float(cost), {"id": data.get("id"), "usage": usage, "model": data.get("model") or model,
         **searched([], cites)})


# Claude Opus 5.5 / Sonnet 5.5 list prices per token, for cost tracking.
CLAUDE_PRICES = {
    "claude-opus-5-5": (4e-6, 20e-6),
    "claude-sonnet-5-5": (2e-6, 10e-6),
    "claude-haiku-5-5": (0.1e-6, 0.5e-6),
}


def claude_cost(model: str, usage) -> float:
    pin, pout = CLAUDE_PRICES.get(model, (4e-6, 20e-6))
    searches = getattr(getattr(usage, "server_tool_use", None), "web_search_requests", 0) or 0
    return usage.input_tokens * pin + usage.output_tokens * pout + searches * 0.01


def claude_api(prompt: str, model: str | None = None) -> EngineResult:
    import anthropic

    client = anthropic.Anthropic()
    model = model or config.CLAUDE_ENGINE_MODEL
    messages = [{"role": "user", "content": prompt}]
    texts, cites, results, queries, cost = [], [], [], [], 0.0
    container = None
    for _ in range(4):  # continue on pause_turn (long server-tool turns)
        extra = {"container": container} if container else {}
        resp = client.beta.messages.create(
            model=model,
            max_tokens=16000,
            system=SYSTEM_KO,
            messages=messages,
            tools=[{
                "type": "web_search_20260318",
                "name": "web_search",
                "max_uses": 5,
                "user_location": {"type": "approximate", "country": "KR"},
            }],
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            **extra,
        )
        cost += claude_cost(model, resp.usage)
        container = getattr(getattr(resp, "container", None), "id", None) or container
        for block in resp.content:
            if block.type == "server_tool_use" and getattr(block, "name", "") == "web_search":
                q = (getattr(block, "input", None) or {}).get("query")
                if q:
                    queries.append(q)
            if block.type == "web_search_tool_result":
                # Pages the search returned (also those run from inside dynamic filtering's code).
                content = getattr(block, "content", None)
                if isinstance(content, list):
                    results += [cite(getattr(r, "url", None), getattr(r, "title", None)) for r in content]
            if block.type == "text":
                texts.append(block.text)
                for c in getattr(block, "citations", None) or []:
                    cites.append(cite(getattr(c, "url", None), getattr(c, "title", None)))
        if resp.stop_reason == "refusal":
            raise RuntimeError("Claude declined to answer (refusal)")
        if resp.stop_reason != "pause_turn":
            break
        # Keep every paused response, in order, and continue in the same container.
        messages = messages + [{"role": "assistant", "content": resp.content}]
    cites, results = dedupe(cites), dedupe(results)
    # With dynamic filtering the answer may carry no citation objects even though it searched.
    # Then fall back to the pages the search returned, as the Perplexity collector does.
    cited_from = "answer" if cites else ("search_results" if results else None)
    return EngineResult("".join(texts), cites or results, cost, {
        "model": getattr(resp, "model", None) or model, "cited_from": cited_from,
        "answer_citations": len(cites), "search_results": len(results),
        **searched(queries, cites or results)})
