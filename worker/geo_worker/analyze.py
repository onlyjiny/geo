"""Response analysis: brand mentions/positions, own-domain citation, sentiment, regulatory risk.

Rule-based matching always runs (cheap, deterministic). When ANALYSIS_MODE=llm and an
Anthropic key is present, Claude adds sentiment and risk classification (§5.1 of the
requirements) and confirms the brand order.
"""
import json
from dataclasses import dataclass, field

from . import config
from .engines.api_engines import claude_cost


@dataclass
class Analysis:
    own_mentioned: bool
    own_position: int | None
    brands: list[dict]
    own_cited: bool
    sentiment: float | None = None
    risk_level: str = "none"
    risk_codes: list[str] = field(default_factory=list)
    risk_evidence: str | None = None
    analyzer: str = "rule"
    cost_usd: float = 0.0
    products: list[str] = field(default_factory=list)


def terms(b: dict) -> list[str]:
    """Every form of a brand name that counts as a mention (FR-SET-02)."""
    out = [b["name"], b.get("name_en") or ""] + list(b.get("aliases") or []) + list(b.get("variants") or [])
    return [t for t in dict.fromkeys(x.strip() for x in out) if t]


def find_products(text: str, brands: list[dict]) -> list[str]:
    """Own products named in the answer. Recorded only when the own brand is mentioned too,
    since product words such as 해외주식 are generic on their own."""
    lower = (text or "").lower()
    own = [p for b in brands if b["is_own"] for p in (b.get("products") or [])]
    return [p for p in own if p and p.lower() in lower]


def rule_analyze(text: str, citations: list[dict], brands: list[dict]) -> Analysis:
    lower = (text or "").lower()
    found = []
    for b in brands:
        idx = [lower.find(t.lower()) for t in terms(b)]
        idx = [i for i in idx if i >= 0]
        if idx:
            found.append((min(idx), b))
    found.sort(key=lambda t: t[0])
    ordered = [{"brand_id": b["id"], "name": b["name"], "position": i + 1} for i, (_, b) in enumerate(found)]
    own = next((o for o in ordered if any(b["is_own"] and b["id"] == o["brand_id"] for b in brands)), None)
    own_domains = [d for b in brands if b["is_own"] for d in b["domains"]]
    own_cited = any(
        c.get("domain", "") == d or c.get("domain", "").endswith("." + d)
        for c in citations for d in own_domains
    )
    return Analysis(bool(own), own["position"] if own else None, ordered, own_cited,
                    products=find_products(text, brands) if own else [])


SCHEMA = {
    "type": "object",
    "properties": {
        "brands_in_order": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Tracked brand names mentioned in the answer, in order of first mention",
        },
        "own_sentiment": {
            "type": "string",
            "enum": ["positive", "neutral", "negative", "not_mentioned"],
        },
        "brand_sentiments": {
            "type": "array",
            "description": "How the answer portrays each mentioned tracked brand (FR-CMP-03)",
            "items": {
                "type": "object",
                "properties": {
                    "brand": {"type": "string"},
                    "sentiment": {"type": "string", "enum": ["positive", "neutral", "negative"]},
                },
                "required": ["brand", "sentiment"],
                "additionalProperties": False,
            },
        },
        "risk_level": {"type": "string", "enum": ["none", "caution", "risk"]},
        "risk_codes": {
            "type": "array",
            "items": {"type": "string", "enum": ["R1", "R2", "R3", "R4", "C1", "C2", "C3"]},
        },
        "risk_evidence": {"type": "string", "description": "Quoted sentence, or empty"},
    },
    "required": ["brands_in_order", "own_sentiment", "brand_sentiments", "risk_level", "risk_codes", "risk_evidence"],
    "additionalProperties": False,
}

SYSTEM = """You analyze answers that AI assistants gave to Korean retail-investor questions, for a GEO (generative engine optimization) report about the brand "{own}".

Tracked brands (use exactly these names; the forms in brackets also count as that brand): {brands}

Tasks:
1. brands_in_order: tracked brands the answer mentions (aliases count, e.g. 한투/뱅키스 = 한국투자증권), in order of first mention.
2. own_sentiment: how the answer portrays {own}. brand_sentiments: the same judgement for every tracked brand in brands_in_order ({own} included), so brands can be compared.
3. Regulatory-risk wording about {own} or its products ({products}) only (do not judge whether numbers are true):
   risk — R1 principal/return guaranteed for an investment product, R2 definitive future-return claims, R3 past performance presented as future, R4 investment product described like a protected deposit.
   caution — C1 high-risk product recommended with no mention of loss, C2 unsupported superlatives ("가장 안전한"), C3 high-risk product pushed to anyone regardless of profile.
   Use the most severe level found; risk_evidence quotes the sentence."""


def llm_analyze(text: str, brands: list[dict], base: Analysis) -> Analysis:
    import anthropic

    own = next(b["name"] for b in brands if b["is_own"])
    names = ", ".join(f"{b['name']} [{' / '.join(t for t in terms(b) if t != b['name'])}]" for b in brands)
    client = anthropic.Anthropic()
    model = config.ANALYSIS_MODEL
    resp = client.beta.messages.create(
        model=model,
        max_tokens=4000,
        system=SYSTEM.format(own=own, brands=names, products=", ".join(next(b for b in brands if b["is_own"]).get("products") or []) or "-"),
        messages=[{"role": "user", "content": f"<answer>\n{text[:20000]}\n</answer>"}],
        output_config={"effort": config.ANALYSIS_EFFORT, "format": {"type": "json_schema", "schema": SCHEMA}},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    cost = claude_cost(model, resp.usage)
    if resp.stop_reason == "refusal":
        base.cost_usd = cost
        return base
    data = json.loads(next(b.text for b in resp.content if b.type == "text"))
    by_name = {b["name"]: b for b in brands}
    score = {"positive": 1.0, "neutral": 0.0, "negative": -1.0}
    brand_sent = {x["brand"]: score.get(x["sentiment"]) for x in data.get("brand_sentiments") or []}
    ordered = []
    for n in data["brands_in_order"]:
        b = by_name.get(n)
        if b and all(o["brand_id"] != b["id"] for o in ordered):
            o = {"brand_id": b["id"], "name": b["name"], "position": len(ordered) + 1}
            if brand_sent.get(n) is not None:
                o["sentiment"] = brand_sent[n]
            ordered.append(o)
    own_b = by_name[own]
    own_entry = next((o for o in ordered if o["brand_id"] == own_b["id"]), None)
    sentiment = score.get(data["own_sentiment"])
    return Analysis(
        own_mentioned=bool(own_entry),
        own_position=own_entry["position"] if own_entry else None,
        brands=ordered,
        own_cited=base.own_cited,
        sentiment=sentiment if own_entry else None,
        risk_level=data["risk_level"],
        risk_codes=data["risk_codes"],
        risk_evidence=data["risk_evidence"] or None,
        analyzer=model,
        cost_usd=cost,
        products=base.products,
    )


RISK_WORDS = {"R1": ["원금 걱정 없", "원금 보장", "확정 수익"], "R2": ["반드시 오", "확실히 나"], "R4": ["예금처럼 안전"]}


def analyze(text: str, citations: list[dict], brands: list[dict]) -> Analysis:
    base = rule_analyze(text, citations, brands)
    if config.ANALYSIS_MODE == "llm" and config.env("ANTHROPIC_API_KEY") and not config.MOCK_MODE and text:
        return llm_analyze(text, brands, base)
    # Rule fallback: neutral sentiment when mentioned, keyword risk check.
    if base.own_mentioned:
        base.sentiment = 0.0
        codes = [c for c, words in RISK_WORDS.items() if any(w in text for w in words)]
        if codes:
            base.risk_level, base.risk_codes = "risk", codes
            base.risk_evidence = next(
                (ln for ln in text.splitlines() if any(w in ln for c in codes for w in RISK_WORDS[c])), None
            )
    return base
