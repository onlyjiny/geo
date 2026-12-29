"""Run metrics and GEO Score (requirements §4.10, §5).

Readiness (20%) comes from the latest finished site audit (site_audit.py) when the run is scored.
Without an audit the score uses the other four parts (80 points) rescaled to 0–100.

Brand questions (prompts that name our own brand, type '브랜드 직접 질의') always mention us, so
they are left out of visibility, citation and competition (and brand SOV) and count only for
perception: how the answers describe us and whether they use risky wording.

API and web-screen answers both count, one answer one vote. Engine coverage counts engines, not
channels: ChatGPT is one engine, covered when either its API or its screen mentions us.
"""
from collections import defaultdict

from . import site_audit

BRAND_INTENTS = ("브랜드 직접 질의", "브랜드")  # '브랜드' = value before the v0.11 classes
WEIGHTS = {"visibility": 30, "citation": 20, "competitive": 20, "perception": 10}
READINESS_WEIGHT = 20


def geo_score(parts: dict, readiness: float | None) -> float:
    total = sum(parts[k] * w for k, w in WEIGHTS.items())
    if readiness is None:
        return total / sum(WEIGHTS.values())
    return (total + READINESS_WEIGHT * readiness) / (sum(WEIGHTS.values()) + READINESS_WEIGHT)


def _metrics(all_rows: list[dict], engines_total: int, readiness: float | None = None) -> dict:
    """all_rows: every answer. Visibility, citation and competition use the non-brand ones."""
    rows = [r for r in all_rows if not r["brand_q"]]
    n = len(rows) or 1
    wsum = sum(r["importance"] for r in rows) or 1
    mention = sum(r["importance"] * r["own_mentioned"] for r in rows) / wsum
    cited = sum(r["own_cited"] for r in rows) / n
    own_w = all_w = 0.0
    for r in rows:
        for b in r["brands"]:
            w = 1.0 / b["position"]
            all_w += w
            if b["brand_id"] == r["own_brand_id"]:
                own_w += w
    sov = own_w / all_w if all_w else 0.0
    pos = [r["own_position"] for r in rows if r["own_position"]]
    avg_pos = sum(pos) / len(pos) if pos else None
    sent = [float(r["sentiment"]) for r in all_rows if r["sentiment"] is not None]
    sentiment = sum(sent) / len(sent) if sent else None
    risk = sum(2 if r["risk_level"] == "risk" else 1 if r["risk_level"] == "caution" else 0 for r in all_rows) / len(all_rows)
    engines_with = len({r["engine"] for r in rows if r["own_mentioned"]})
    coverage = engines_with / engines_total if engines_total else 0.0

    visibility = 100 * (0.8 * mention + 0.2 * coverage)
    citation = 100 * cited
    rank_score = max(0.0, 1 - (avg_pos - 1) / 5) if avg_pos else 0.0
    competitive = 100 * (0.6 * sov + 0.4 * rank_score)
    perception = 100 * (0.7 * (((sentiment or 0) + 1) / 2) + 0.3 * (1 - min(1.0, risk)))
    parts = {"visibility": visibility, "citation": citation, "competitive": competitive, "perception": perception}
    geo = geo_score(parts, readiness)
    return {
        "sample_count": len(rows), "mention_rate": mention, "citation_rate": cited, "sov": sov,
        "avg_position": avg_pos, "sentiment": sentiment, "risk_rate": risk, "engine_coverage": coverage,
        **parts, "geo_score": geo,
    }


def compute(c, run_id: int, keep_readiness: bool = False) -> None:
    rows = c.execute(
        """
        select r.engine_code, e.engine, a.*, p.importance::float as importance, p.intent = any(%s) as brand_q,
               (select id from brands b where b.project_id = p.project_id and b.is_own limit 1) as own_brand_id
        from responses r
        join analyses a on a.response_id = r.id
        join prompts p on p.id = r.prompt_id
        join engines e on e.code = r.engine_code
        where r.run_id = %s and r.status = 'ok'
        """,
        (list(BRAND_INTENTS), run_id),
    ).fetchall()
    engines_total = len({r["engine"] for r in rows})
    if keep_readiness:  # rescoring an old run: keep the audit it was scored with
        old = c.execute(
            "select readiness, readiness_audit_id from run_metrics where run_id = %s and engine_code = 'all'", (run_id,)
        ).fetchone()
        audit = {"readiness": old["readiness"], "id": old["readiness_audit_id"]} if old and old["readiness"] is not None else None
    else:
        audit = site_audit.latest_readiness(c)
    readiness = float(audit["readiness"]) if audit else None
    c.execute("delete from run_metrics where run_id = %s", (run_id,))
    c.execute("delete from brand_metrics where run_id = %s", (run_id,))
    if not rows:
        return
    groups = defaultdict(list)
    for r in rows:
        groups[r["engine_code"]].append(r)
    groups["all"] = rows
    for code, g in groups.items():
        m = _metrics(g, engines_total if code == "all" else 1, readiness)
        m["readiness"] = readiness
        m["readiness_audit_id"] = audit["id"] if audit else None
        cols = ["run_id", "engine_code", *m.keys()]
        c.execute(
            f"insert into run_metrics ({', '.join(cols)}) values ({', '.join(['%s'] * len(cols))})",
            (run_id, code, *m.values()),
        )
    # Per-brand share of voice for the competition view (non-brand questions only).
    weights, mentions, positions = defaultdict(float), defaultdict(int), defaultdict(list)
    plain = [r for r in rows if not r["brand_q"]] or rows
    for r in plain:
        for b in r["brands"]:
            weights[b["brand_id"]] += 1.0 / b["position"]
            mentions[b["brand_id"]] += 1
            positions[b["brand_id"]].append(b["position"])
    total = sum(weights.values()) or 1
    for bid in weights:
        c.execute(
            "insert into brand_metrics (run_id, brand_id, mention_rate, sov, avg_position) values (%s,%s,%s,%s,%s)",
            (run_id, bid, mentions[bid] / len(plain), weights[bid] / total, sum(positions[bid]) / len(positions[bid])),
        )


def rescore_all(c) -> int:
    """Recompute stored metrics of every finished run with the current rules (keeps each run's readiness)."""
    ids = [r["id"] for r in c.execute("select id from runs where status = 'done' order by id").fetchall()]
    for rid in ids:
        compute(c, rid, keep_readiness=True)
    return len(ids)
