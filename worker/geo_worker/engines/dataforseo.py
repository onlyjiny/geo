"""Browser-surface results via DataForSEO (what real users see on the web UI).

Endpoints (docs.dataforseo.com/v3): LLM scraper for ChatGPT/Gemini, SERP for Google
AI Overviews (organic results, item type "ai_overview") and AI Mode.
Perplexity's web UI is collected via ScraperAPI (scraperapi.py). Claude and Copilot web UIs
have no usable collector (Claude is covered by its API).
"""
import httpx

from .. import config
from .base import EngineResult, cite, dedupe

BASE = "https://api.dataforseo.com"
UNIT_COST = {"llm": 0.004, "serp": 0.004}


def _post(path: str, keyword: str) -> dict:
    r = httpx.post(
        BASE + path,
        auth=(config.DATAFORSEO_LOGIN or "", config.DATAFORSEO_PASSWORD or ""),
        json=[{
            "keyword": keyword,
            "location_code": config.DFS_LOCATION_CODE,
            "language_code": config.DFS_LANGUAGE_CODE,
        }],
        timeout=httpx.Timeout(300.0, connect=15.0),
    )
    if r.status_code >= 400:
        # DataForSEO explains rejections (unverified account, IP allowlist, balance...) in the body.
        try:
            body = r.json()
            msg = f"{body.get('status_code')}: {body.get('status_message')}"
        except ValueError:
            msg = r.text[:300]
        raise RuntimeError(f"DataForSEO HTTP {r.status_code} ({msg}) — {path}")
    data = r.json()
    task = (data.get("tasks") or [{}])[0]
    if task.get("status_code") not in (20000, None):
        raise RuntimeError(f"DataForSEO {task.get('status_code')}: {task.get('status_message')}")
    result = (task.get("result") or [None])[0]
    if not result:
        raise RuntimeError("DataForSEO returned no result")
    return result


def _llm(path: str, prompt: str) -> EngineResult:
    res = _post(path, prompt)
    text = res.get("markdown") or "\n".join(i.get("markdown") or "" for i in res.get("items") or [])
    cites = dedupe([cite(s.get("url"), s.get("title")) for s in res.get("sources") or []])
    return EngineResult(text, cites, UNIT_COST["llm"], {"check_url": res.get("check_url"), "model": res.get("model")})


def chatgpt_web(prompt: str, model: str | None = None) -> EngineResult:  # model: fixed by the web UI
    return _llm("/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced", prompt)


def gemini_web(prompt: str, model: str | None = None) -> EngineResult:  # model: fixed by the web UI
    return _llm("/v3/ai_optimization/gemini/llm_scraper/live/advanced", prompt)


def _ai_overview(path: str, prompt: str) -> EngineResult:
    res = _post(path, prompt)
    for item in res.get("items") or []:
        if item.get("type") != "ai_overview":
            continue
        text = item.get("markdown") or "\n".join(e.get("text") or "" for e in item.get("items") or [])
        refs = list(item.get("references") or [])
        for el in item.get("items") or []:
            refs += el.get("references") or []
        cites = dedupe([cite(r.get("url"), r.get("title")) for r in refs])
        return EngineResult(text, cites, UNIT_COST["serp"], {"check_url": res.get("check_url")})
    # No AI answer shown for this query: empty answer (counts as "not mentioned").
    return EngineResult("", [], UNIT_COST["serp"], {"check_url": res.get("check_url"), "no_ai_answer": True})


def google_aio_web(prompt: str, model: str | None = None) -> EngineResult:  # model: fixed by the web UI
    return _ai_overview("/v3/serp/google/organic/live/advanced", prompt)


def google_aimode_web(prompt: str, model: str | None = None) -> EngineResult:  # model: fixed by the web UI
    return _ai_overview("/v3/serp/google/ai_mode/live/advanced", prompt)
