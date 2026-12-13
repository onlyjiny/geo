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
MOCK_MODE = env("MOCK_MODE", "0") == "1"
SAMPLES = int(env("SAMPLES", "3"))
CONCURRENCY = int(env("CONCURRENCY", "4"))
PROJECT_ID = int(env("PROJECT_ID", "1"))

# Analysis: "llm" uses Claude when ANTHROPIC_API_KEY is set, otherwise rule-based.
ANALYSIS_MODE = env("ANALYSIS_MODE", "llm")
ANALYSIS_MODEL = env("ANALYSIS_MODEL", "claude-opus-5-5")
ANALYSIS_EFFORT = env("ANALYSIS_EFFORT", "low")

# Engine models (collection targets)
OPENAI_MODEL = env("OPENAI_MODEL", "gpt-5-mini")
GEMINI_MODEL = env("GEMINI_MODEL", "gemini-2.5-flash")
PERPLEXITY_MODEL = env("PERPLEXITY_MODEL", "sonar")
CLAUDE_ENGINE_MODEL = env("CLAUDE_ENGINE_MODEL", "claude-opus-5-5")

# DataForSEO (browser-surface results)
DATAFORSEO_LOGIN = env("DATAFORSEO_LOGIN")
DATAFORSEO_PASSWORD = env("DATAFORSEO_PASSWORD")
DFS_LOCATION_CODE = int(env("DFS_LOCATION_CODE", "2410"))  # South Korea
DFS_LANGUAGE_CODE = env("DFS_LANGUAGE_CODE", "ko")
