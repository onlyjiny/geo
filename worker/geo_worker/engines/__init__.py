"""Engine registry.

An engine row (engines table) names an `adapter` — the collector that runs it — and an
optional `model`. Several rows may share an adapter (e.g. two Claude models via the API).
web/lib/engines.ts keeps the same catalog for the settings screen.
"""
from .. import config
from . import api_engines, dataforseo, mock, scraperapi
from .base import searched

COLLECTORS = {
    "chatgpt_web": dataforseo.chatgpt_web,
    "chatgpt_api": api_engines.openai_api,
    "google_aio_web": dataforseo.google_aio_web,
    "google_aimode_web": dataforseo.google_aimode_web,
    "gemini_web": dataforseo.gemini_web,
    "gemini_api": api_engines.gemini_api,
    "perplexity_web": scraperapi.perplexity_web,
    "perplexity_api": api_engines.perplexity_api,
    "claude_api": api_engines.claude_api,
}

DEFAULT_MODEL = {
    "chatgpt_api": lambda: config.OPENAI_MODEL,
    "gemini_api": lambda: config.GEMINI_MODEL,
    "perplexity_api": lambda: config.PERPLEXITY_MODEL,
    "claude_api": lambda: config.CLAUDE_ENGINE_MODEL,
}

_dfs = lambda: bool(config.DATAFORSEO_LOGIN and config.DATAFORSEO_PASSWORD)  # noqa: E731
REQUIRES = {
    "chatgpt_web": _dfs,
    "google_aio_web": _dfs,
    "google_aimode_web": _dfs,
    "gemini_web": _dfs,
    "perplexity_web": lambda: bool(config.SCRAPERAPI_KEY),
    "chatgpt_api": lambda: bool(config.env("OPENAI_API_KEY")),
    "gemini_api": lambda: bool(config.env("GEMINI_API_KEY")),
    "perplexity_api": lambda: bool(config.env("PERPLEXITY_API_KEY")),
    "claude_api": lambda: bool(config.env("ANTHROPIC_API_KEY")),
}


def disabled() -> set[str]:
    return {c.strip() for c in (config.env("DISABLED_ENGINES", "") or "").split(",") if c.strip()}


def available(engine: dict) -> bool:
    """Turned on by the user, adapter known, and credentials present (or mock mode)."""
    adapter = engine.get("adapter") or engine["code"]
    if not engine.get("active", True) or engine["code"] in disabled() or adapter not in COLLECTORS:
        return False
    return config.MOCK_MODE or REQUIRES[adapter]()


def model_of(engine: dict) -> str | None:
    adapter = engine.get("adapter") or engine["code"]
    return engine.get("model") or (DEFAULT_MODEL[adapter]() if adapter in DEFAULT_MODEL else None)


def collect(engine: dict, prompt: str, sample_no: int, brands: list[dict]):
    adapter = engine.get("adapter") or engine["code"]
    if config.MOCK_MODE:
        res = mock.make(engine["code"], brands)(prompt, sample_no)
        res.raw["model"] = f"{model_of(engine) or '서비스 기본'} (목업)"
        if adapter in DEFAULT_MODEL:  # API engines record their web searches
            res.raw.update(searched([prompt], res.citations))
        return res
    return COLLECTORS[adapter](prompt, model_of(engine))
