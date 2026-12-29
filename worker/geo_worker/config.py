"""Settings from environment (.env at repo root or worker/ is loaded for local runs)."""
import os
from pathlib import Path

from dotenv import load_dotenv

_root = Path(__file__).resolve().parents[2]
for p in (_root / ".env", _root / "worker" / ".env"):
    if p.exists():
        load_dotenv(p, override=False)


def env(name: str, default: str | None = None) -> str | None:
    v = os.environ.get(name)
    return v if v not in (None, "") else default


DATABASE_URL = env("DATABASE_URL")


def refresh() -> None:
    """(Re)read settings from os.environ; called again after admin-site settings are applied."""
    g = globals()
    g["MOCK_MODE"] = env("MOCK_MODE", "0") == "1"
    g["SAMPLES"] = int(env("SAMPLES", "3"))
    g["CONCURRENCY"] = int(env("CONCURRENCY", "4"))
    g["RETRIES"] = int(env("RETRIES", "2"))  # extra attempts per failed call
    g["PROJECT_ID"] = int(env("PROJECT_ID", "1"))

    # Analysis: "llm" uses Claude when ANTHROPIC_API_KEY is set, otherwise rule-based.
    g["ANALYSIS_MODE"] = env("ANALYSIS_MODE", "llm")
    g["ANALYSIS_MODEL"] = env("ANALYSIS_MODEL", "claude-opus-5-5")
    g["ANALYSIS_EFFORT"] = env("ANALYSIS_EFFORT", "low")

    # Engine models (collection targets)
    g["OPENAI_MODEL"] = env("OPENAI_MODEL", "gpt-5-mini")
    g["GEMINI_MODEL"] = env("GEMINI_MODEL", "gemini-2.5-flash")
    g["PERPLEXITY_MODEL"] = env("PERPLEXITY_MODEL", "sonar")
    g["CLAUDE_ENGINE_MODEL"] = env("CLAUDE_ENGINE_MODEL", "claude-opus-5-5")

    # Web-screen collection: default provider (engines.WEB_PROVIDERS) and provider keys
    g["WEB_PROVIDER"] = env("WEB_PROVIDER", "honeyb")
    g["HONEYB_API_KEY"] = env("HONEYB_API_KEY")
    g["DATAFORSEO_LOGIN"] = env("DATAFORSEO_LOGIN")
    g["DATAFORSEO_PASSWORD"] = env("DATAFORSEO_PASSWORD")
    g["SCRAPERAPI_KEY"] = env("SCRAPERAPI_KEY")
    # Google geo-target code and language; used by DataForSEO and Honeyb
    g["DFS_LOCATION_CODE"] = int(env("DFS_LOCATION_CODE", "2410"))  # South Korea
    g["DFS_LANGUAGE_CODE"] = env("DFS_LANGUAGE_CODE", "ko")


refresh()
