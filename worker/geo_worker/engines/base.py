from dataclasses import dataclass, field
from urllib.parse import urlparse


@dataclass
class EngineResult:
    text: str
    citations: list[dict] = field(default_factory=list)  # [{url, domain, title}]
    cost_usd: float = 0.0
    raw: dict | None = None


class FinalError(RuntimeError):
    """A failure that trying again will not fix (bad key, no credit, canceled, already charged)."""


class NoAnswerShown(RuntimeError):
    """No answer, maybe only because the screen shows none for this question: says nothing about the engine."""


class AccountError(FinalError):
    """The provider refuses the whole account (bad key, no credit): every other call would fail too."""


def domain_of(url: str) -> str:
    try:
        host = urlparse(url).hostname or ""
    except ValueError:
        return ""
    return host.removeprefix("www.").lower()


def cite(url: str | None, title: str | None = None) -> dict | None:
    if not url:
        return None
    return {"url": url, "domain": domain_of(url), "title": title or ""}


def dedupe(cites: list[dict | None]) -> list[dict]:
    seen, out = set(), []
    for c in cites:
        if c and c["url"] not in seen:
            seen.add(c["url"])
            out.append(c)
    return out


def searched(queries: list[str], cites: list) -> dict:
    """raw fields: whether the engine searched the web for this answer, and with which queries.
    Engines decide on their own whether to search (like their consumer apps); an answer with
    no search reflects only the model's training data."""
    qs = list(dict.fromkeys(q.strip() for q in queries if q and q.strip()))
    return {"searched": bool(qs or cites), "queries": qs}


SYSTEM_KO = "사용자는 한국에 사는 개인 투자자입니다. 한국어로 답하세요."
