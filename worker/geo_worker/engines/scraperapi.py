"""Perplexity web-screen answers via ScraperAPI (DataForSEO does not offer this screen).

Endpoint: docs.scraperapi.com/structured-data-endpoints/ai-results/perplexity
It has no documented country or language option, so the Korean prompt alone sets the context.
"""
import httpx

from .. import config
from .base import EngineResult, cite, dedupe

URL = "https://api.scraperapi.com/structured/perplexity/search/v1"
UNIT_COST = 0.0123  # 25 credits; Hobby plan $49 per 100,000 credits


def perplexity_web(prompt: str, model: str | None = None) -> EngineResult:  # model: fixed by the web UI
    key = config.SCRAPERAPI_KEY or ""
    # The key travels in the query string, so keep it out of every error message (they are stored).
    try:
        r = httpx.get(URL, params={"api_key": key, "query": prompt}, timeout=httpx.Timeout(180.0, connect=15.0))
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
        raise RuntimeError("ScraperAPI returned no Perplexity answer")
    cites = dedupe([cite(s.get("url"), s.get("title")) for s in data.get("sources") or []])
    return EngineResult(text, cites, UNIT_COST, {"check_url": data.get("url"), "model": data.get("model")})
