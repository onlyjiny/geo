"""Engine registry. Each collector takes a prompt string and returns EngineResult."""
from .. import config
from . import api_engines, dataforseo, mock

COLLECTORS = {
    "chatgpt_web": dataforseo.chatgpt_web,
    "chatgpt_api": api_engines.openai_api,
    "google_aio_web": dataforseo.google_aio_web,
    "google_aimode_web": dataforseo.google_aimode_web,
    "gemini_web": dataforseo.gemini_web,
    "gemini_api": api_engines.gemini_api,
    "perplexity_api": api_engines.perplexity_api,
    "claude_api": api_engines.claude_api,
}

_dfs = lambda: bool(config.DATAFORSEO_LOGIN and config.DATAFORSEO_PASSWORD)  # noqa: E731
REQUIRES = {
    "chatgpt_web": _dfs,
    "google_aio_web": _dfs,
    "google_aimode_web": _dfs,
    "gemini_web": _dfs,
    "chatgpt_api": lambda: bool(config.env("OPENAI_API_KEY")),
    "gemini_api": lambda: bool(config.env("GEMINI_API_KEY")),
    "perplexity_api": lambda: bool(config.env("PERPLEXITY_API_KEY")),
    "claude_api": lambda: bool(config.env("ANTHROPIC_API_KEY")),
}

def disabled() -> set[str]:
    return {c.strip() for c in (config.env("DISABLED_ENGINES", "") or "").split(",") if c.strip()}


def available(code: str) -> bool:
    if code in disabled():
        return False
    return config.MOCK_MODE or REQUIRES[code]()


def collect(code: str, prompt: str, sample_no: int):
    if config.MOCK_MODE:
        return mock.make(code)(prompt, sample_no)
    return COLLECTORS[code](prompt)
