"""Run metrics and GEO Score (requirements §4.10, §5).

Readiness (20%) comes from the latest finished site audit (site_audit.py) when the run is scored.
Without an audit the score uses the other four parts (80 points) rescaled to 0–100.
"""
from collections import defaultdict

from . import site_audit

WEIGHTS = {"visibility": 30, "citation": 20, "competitive": 20, "perception": 10}
READINESS_WEIGHT = 20


def geo_score(parts: dict, readiness: float | None) -> float:
    total = sum(parts[k] * w for k, w in WEIGHTS.items())
    if readiness is None:
        return total / sum(WEIGHTS.values())
    return (total + READINESS_WEIGHT * readiness) / (sum(WEIGHTS.values()) + READINESS_WEIGHT)


def _metrics(rows: list[dict], engines_total: int, readiness: float | None = None) -> dict:
    n = len(rows)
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
    sent = [float(r["sentiment"]) for r in rows if r["sentiment"] is not None]
    sentiment = sum(sent) / len(sent) if sent else None
    risk = sum(2 if r["risk_level"] == "risk" else 1 if r["risk_level"] == "caution" else 0 for r in rows) / n
    engines_with = len({r["engine_code"] for r in rows if r["own_mentioned"]})
    coverage = engines_with / engines_total if engines_total else 0.0

    visibility = 100 * (0.8 * mention + 0.2 * coverage)
    citation = 100 * cited
    rank_score = max(0.0, 1 - (avg_pos - 1) / 5) if avg_pos else 0.0
    competitive = 100 * (0.6 * sov + 0.4 * rank_score)
    perception = 100 * (0.7 * (((sentiment or 0) + 1) / 2) + 0.3 * (1 - min(1.0, risk)))
    parts = {"visibility": visibility, "citation": citation, "competitive": competitive, "perception": perception}
    geo = geo_score(parts, readiness)
    return {
        "sample_count": n, "mention_rate": mention, "citation_rate": cited, "sov": sov,
        "avg_position": avg_pos, "sentiment": sentiment, "risk_rate": risk, "engine_coverage": coverage,
        **parts, "geo_score": geo,
    }


def compute(c, run_id: int) -> None:
    rows = c.execute(
        """
        select r.engine_code, a.*, p.importance::float as importance,
               (select id from brands b where b.project_id = p.project_id and b.is_own limit 1) as own_brand_id
        from responses r
        join analyses a on a.response_id = r.id
        join prompts p on p.id = r.prompt_id
        where r.run_id = %s and r.status = 'ok'
        """,
        (run_id,),
    ).fetchall()
    c.execute("delete from run_metrics where run_id = %s", (run_id,))
    c.execute("delete from brand_metrics where run_id = %s", (run_id,))
    if not rows:
        return
    engines_total = len({r["engine_code"] for r in rows})
    audit = site_audit.latest_readiness(c)
    readiness = audit["readiness"] if audit else None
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
    # Per-brand share of voice for the competition view.
    weights, mentions, positions = defaultdict(float), defaultdict(int), defaultdict(list)
    for r in rows:
        for b in r["brands"]:
            weights[b["brand_id"]] += 1.0 / b["position"]
            mentions[b["brand_id"]] += 1
            positions[b["brand_id"]].append(b["position"])
    total = sum(weights.values()) or 1
    for bid in weights:
        c.execute(
            "insert into brand_metrics (run_id, brand_id, mention_rate, sov, avg_position) values (%s,%s,%s,%s,%s)",
            (run_id, bid, mentions[bid] / len(rows), weights[bid] / total, sum(positions[bid]) / len(positions[bid])),
        )
