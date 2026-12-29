"""Web-screen answers via ScraperAPI structured endpoints (docs.scraperapi.com, "AI results", beta).

Only AI Mode takes a country/language (gl, hl); for the others the Korean prompt alone sets the
context. AI Overviews are not offered here: their response format is undocumented.
"""
import httpx

from .. import config
from .base import EngineResult, cite, dedupe

BASE = "https://api.scraperapi.com/structured"
CREDIT = 49 / 100_000  # Hobby plan: $49 per 100,000 credits
SPEC = {  # adapter -> (path, extra parameters, credits)
    "chatgpt_web": ("/chatgpt/search/v1", {"sources": "true"}, 75),  # 25 without the cited sources
    "gemini_web": ("/google/gemini", {}, 25),
    "perplexity_web": ("/perplexity/search/v1", {}, 25),
    "google_aimode_web": ("/google/aimode", {"gl": "kr", "hl": "ko"}, 25),
}
UNIT_COST = {a: round(credits * CREDIT, 4) for a, (_, _, credits) in SPEC.items()}


def collect(adapter: str, prompt: str) -> EngineResult:
    path, extra, _ = SPEC[adapter]
    key = config.SCRAPERAPI_KEY or ""
    # The key travels in the query string, so keep it out of every error message (they are stored).
    try:
        r = httpx.get(BASE + path, params={"api_key": key, "query": prompt, **extra},
                      timeout=httpx.Timeout(180.0, connect=15.0))
    except httpx.HTTPError as e:
        raise RuntimeError(f"ScraperAPI request failed: {type(e).__name__}") from None
    if r.status_code != 200:
        body = r.text[:300]
        raise RuntimeError(f"ScraperAPI HTTP {r.status_code}: {body.replace(key, '***') if key else body}")
    try:
        data = r.json()
    except ValueError:
        raise RuntimeError("ScraperAPI returned a non-JSON response") from None
    text = data.get("answer") or ""
    if not text.strip():  # a failed scrape, not an answer without brands
        raise RuntimeError("ScraperAPI returned no answer")
    cites = dedupe([cite(s.get("url"), s.get("title")) for s in data.get("sources") or []])
    return EngineResult(text, cites, UNIT_COST[adapter], {"check_url": data.get("url"), "model": data.get("model")})
