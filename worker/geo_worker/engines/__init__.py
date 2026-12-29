"""Engine registry.

An engine row (engines table) names an `adapter`: what is collected (e.g. chatgpt_web = the
ChatGPT web screen). API adapters have one collector each. Web-screen adapters are collected by a
provider the admin picks: the engine's own `provider`, or the default (WEB_PROVIDER setting).
To add a provider, write its module and add it to WEB_PROVIDERS.
web/lib/engines.ts keeps the same catalog (providers, screens, prices) for the settings screen.
"""
from .. import config
from . import api_engines, dataforseo, honeyb, mock, scraperapi
from .base import AccountError, FinalError, NoAnswerShown, searched

API_COLLECTORS = {
    "chatgpt_api": api_engines.openai_api,
    "gemini_api": api_engines.gemini_api,
    "perplexity_api": api_engines.perplexity_api,
    "claude_api": api_engines.claude_api,
}

DEFAULT_MODEL = {
    "chatgpt_api": lambda: config.OPENAI_MODEL,
    "gemini_api": lambda: config.GEMINI_MODEL,
    "perplexity_api": lambda: config.PERPLEXITY_MODEL,
    "claude_api": lambda: config.CLAUDE_ENGINE_MODEL,
}

API_KEY = {
    "chatgpt_api": "OPENAI_API_KEY",
    "gemini_api": "GEMINI_API_KEY",
    "perplexity_api": "PERPLEXITY_API_KEY",
    "claude_api": "ANTHROPIC_API_KEY",
}

# provider -> required settings, USD per answer for each screen it offers, and its collector:
# `collect(adapter, prompt)` or, for providers that ask one prompt on many engines at once,
# `many(adapters, prompt, brand, stop)`.
WEB_PROVIDERS = {
    "honeyb": {"keys": ["HONEYB_API_KEY"], "cost": honeyb.UNIT_COST, "many": honeyb.collect_many},
    "dataforseo": {"keys": ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"], "cost": dataforseo.UNIT_COST,
                   "collect": dataforseo.collect},
    "scraperapi": {"keys": ["SCRAPERAPI_KEY"], "cost": scraperapi.UNIT_COST, "collect": scraperapi.collect},
}


def disabled() -> set[str]:
    return {c.strip() for c in (config.env("DISABLED_ENGINES", "") or "").split(",") if c.strip()}


def _adapter(engine: dict) -> str:
    return engine.get("adapter") or engine["code"]


def provider_of(engine: dict) -> str | None:
    """Name of the web-screen provider that collects this engine; None for API engines."""
    if _adapter(engine) in API_COLLECTORS:
        return None
    return engine.get("provider") or config.WEB_PROVIDER


def web_cost(engine: dict) -> float | None:
    """USD per answer with the chosen provider; None when it is an API engine or not offered."""
    return WEB_PROVIDERS.get(provider_of(engine) or "", {}).get("cost", {}).get(_adapter(engine))


def available(engine: dict) -> bool:
    """Turned on by the user, collectable, and credentials present (or mock mode)."""
    if not engine.get("active", True) or engine["code"] in disabled():
        return False
    adapter = _adapter(engine)
    if adapter in API_COLLECTORS:
        keys = [API_KEY[adapter]]
    elif web_cost(engine) is not None:
        keys = WEB_PROVIDERS[provider_of(engine)]["keys"]
    else:
        return False
    return config.MOCK_MODE or all(config.env(k) for k in keys)


def model_of(engine: dict) -> str | None:
    adapter = _adapter(engine)
    return engine.get("model") or (DEFAULT_MODEL[adapter]() if adapter in DEFAULT_MODEL else None)


def takes_many(engine: dict) -> bool:
    """Whether this engine's provider asks one prompt on several engines in one go."""
    return not config.MOCK_MODE and "many" in WEB_PROVIDERS.get(provider_of(engine) or "", {})


def collect_many(group: list[dict], prompt: str, brands: list[dict], stop) -> dict:
    """One prompt on engines of the same provider: engine code -> EngineResult or Exception."""
    provider = provider_of(group[0])
    own = next((b for b in brands if b.get("is_own")), None) or {"name": "", "domains": []}
    got = WEB_PROVIDERS[provider]["many"]([_adapter(e) for e in group], prompt, own, stop)
    for res in got.values():
        if not isinstance(res, Exception):
            res.raw = {**(res.raw or {}), "provider": provider}
    return {e["code"]: got[_adapter(e)] for e in group}


def groups(rows: list[dict]) -> list[list[dict]]:
    """Split engines into groups for collect_many: one provider each, and no screen twice."""
    out: list[list[dict]] = []
    for r in rows:
        for g in out:
            if provider_of(g[0]) == provider_of(r) and _adapter(r) not in [_adapter(x) for x in g]:
                g.append(r)
                break
        else:
            out.append([r])
    return out


def collect(engine: dict, prompt: str, sample_no: int, brands: list[dict]):
    adapter = _adapter(engine)
    if config.MOCK_MODE:
        res = mock.make(engine["code"], brands)(prompt, sample_no)
        res.raw["model"] = f"{model_of(engine) or '서비스 기본'} (목업)"
        if adapter in DEFAULT_MODEL:  # API engines record their web searches
            res.raw.update(searched([prompt], res.citations))
        return res
    if adapter in API_COLLECTORS:
        return API_COLLECTORS[adapter](prompt, model_of(engine))
    provider = provider_of(engine)
    res = WEB_PROVIDERS[provider]["collect"](adapter, prompt)
    res.raw = {**(res.raw or {}), "provider": provider}
    return res
