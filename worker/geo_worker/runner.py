"""Run lifecycle: create -> claim -> collect + analyze (parallel) -> score -> done."""
import logging
import time
import traceback
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from threading import Event, Lock

from psycopg.types.json import Jsonb

from . import analyze as analyzer
from . import config, engines, score
from .db import audit, conn

log = logging.getLogger("geo_worker")
ACTIVE = ("queued", "running", "cancel_requested")
SKIP_AFTER = 3  # questions in a row an engine may fail (retries included) before the run goes on without it
MAX_MINUTES = 320  # stop asking slow web screens in time to score, before GitHub ends the job (350)


def sync_engines(c) -> list[str]:
    """Mark engines enabled when turned on and their credentials are present (or MOCK_MODE)."""
    rows = c.execute("select * from engines order by sort_order").fetchall()
    on = [r["code"] for r in rows if engines.available(r)]
    c.execute("update engines set enabled = (code = any(%s))", (on,))
    for r in rows:  # web-screen prices follow the chosen provider
        cost = engines.web_cost(r)
        if cost is not None and float(r["unit_cost_usd"]) != cost:
            c.execute("update engines set unit_cost_usd = %s where code = %s", (cost, r["code"]))
    return on


def expire_stale(c) -> None:
    c.execute(
        """update runs set status = 'failed', error = 'timed out', finished_at = now()
           where status in ('running','cancel_requested') and started_at < now() - interval '6 hours'"""
    )


def create_run(c, run_type: str, scope: str, official: bool, requested_by: str,
               prompt_ids: list[int] | None = None) -> int:
    expire_stale(c)
    with c.transaction():  # same lock as the web app's manual run, so only one run starts
        c.execute("lock table runs in share row exclusive mode")
        busy = c.execute("select id from runs where status = any(%s) limit 1", (list(ACTIVE),)).fetchone()
        if busy:
            raise SystemExit(f"run #{busy['id']} is already active; not starting another")
        row = c.execute(
            """insert into runs (project_id, run_type, scope, official, requested_by, prompt_ids, samples)
               values (%s,%s,%s,%s,%s,%s,%s) returning id""",
            (config.PROJECT_ID, run_type, scope, official and scope == "core", requested_by, prompt_ids,
             config.SAMPLES),
        ).fetchone()
    audit(c, requested_by, "run.create", {"run_id": row["id"], "type": run_type, "scope": scope})
    return row["id"]


def _work(engine: dict, prompt: dict, sample_no: int, brands: list[dict]):
    """Collect one answer (retrying transient failures, FR-COL-04) and analyze it."""
    tries = max(0, config.RETRIES) + 1
    for attempt in range(tries):
        try:
            res = engines.collect(engine, prompt["text"], sample_no, brands)
            break
        except Exception as e:
            if attempt == tries - 1 or isinstance(e, engines.FinalError):
                raise
            time.sleep(min(60, 5 * 3 ** attempt))  # 5s, 15s, 45s
    return _analyze(res, brands)


def _analyze(res, brands: list[dict]):
    return res, analyzer.analyze(res.text, res.citations, brands)


class _Health:
    """What the threads of one run learned: accounts that were refused, engines that keep failing."""

    def __init__(self):
        self.refused: dict[str, Exception] = {}  # provider -> why it turned the account down
        self.skipped: dict[str, Exception] = {}  # engine code -> why it is no longer asked
        self._fails: dict[str, int] = {}
        self._lock = Lock()

    def note(self, provider: str, code: str, res) -> None:
        with self._lock:
            if isinstance(res, engines.AccountError):
                self.refused.setdefault(provider, res)
            elif not isinstance(res, Exception):
                self._fails[code] = 0
            elif not isinstance(res, engines.NoAnswerShown):
                self._fails[code] = n = self._fails.get(code, 0) + 1
                if n >= SKIP_AFTER and code not in self.skipped:
                    log.warning("%s failed %d questions in a row; skipped for the rest of this run", code, n)
                    self.skipped[code] = engines.FinalError(f"연속 {SKIP_AFTER}회 실패해 이번 수집에서 건너뜀 · 마지막 오류: {res}")


def _work_many(group: list[dict], text: str, brands: list[dict], stop: Event, health: _Health) -> dict:
    """Ask one prompt on several engines of one provider; engines that failed are asked again.
    Returns engine code -> EngineResult or the exception it ended with."""
    provider = engines.provider_of(group[0])
    if provider in health.refused:  # the account was turned down before: do not ask again
        return {g["code"]: health.refused[provider] for g in group}
    out: dict = {g["code"]: health.skipped[g["code"]] for g in group if g["code"] in health.skipped}
    left = asked = [g for g in group if g["code"] not in out]
    if not asked:
        return out
    for attempt in range(max(0, config.RETRIES) + 1):
        if attempt and stop.wait(min(60, 5 * 3 ** (attempt - 1))):
            break
        try:
            out.update(engines.collect_many(left, text, brands, stop))
        except Exception as e:
            out.update({g["code"]: e for g in left})
        left = [g for g in left
                if isinstance(out[g["code"]], Exception) and not isinstance(out[g["code"]], engines.FinalError)]
        if not left:
            break
        left = [g for g in left if g["code"] not in health.skipped]  # another question settled it meanwhile
        if not left:
            break
    if not stop.is_set():
        for g in asked:
            health.note(provider, g["code"], out[g["code"]])
    return out


def process(run_id: int) -> None:
    with conn() as c:
        enabled = sync_engines(c)
        run = c.execute(
            "update runs set status='running', started_at=now() where id=%s and status='queued' returning *",
            (run_id,),
        ).fetchone()
        if not run:
            log.info("run #%s is not queued (canceled or already taken); nothing to do", run_id)
            return
        try:
            _process(c, run, enabled)
        except Exception as e:  # keep the run row truthful
            log.exception("run failed")
            c.execute(
                "update runs set status='failed', error=%s, finished_at=now() where id=%s",
                (f"{e}\n{traceback.format_exc()[-1500:]}", run_id),
            )
            raise


def _raise(e: Exception):
    raise e


def _process(c, run: dict, enabled: list[str]) -> None:
    run_id = run["id"]
    if run["scope"] == "selected" and run["prompt_ids"]:
        prompts = c.execute("select * from prompts where id = any(%s) and deleted_at is null", (run["prompt_ids"],)).fetchall()
    else:
        prompts = c.execute(
            "select * from prompts where project_id=%s and set_type=%s and active and deleted_at is null order by id",
            (run["project_id"], run["scope"] if run["scope"] != "selected" else "core"),
        ).fetchall()
    codes = [e for e in (run["engine_codes"] or enabled) if e in enabled]
    if not codes:
        raise RuntimeError("no engine is enabled: enter API keys on the settings page or use mock mode")
    eng = {r["code"]: r for r in c.execute("select * from engines where code = any(%s)", (codes,)).fetchall()}
    # Own brand first, then tracked competitors (untracked ones are not matched).
    brands = c.execute(
        "select * from brands where project_id=%s and (is_own or tracked) order by is_own desc, id",
        (run["project_id"],),
    ).fetchall()
    items = [(code, p, s) for p in prompts for code in codes
             for s in range(1, (eng[code]["samples"] or run["samples"]) + 1)]
    unit = {r["code"]: float(r["unit_cost_usd"]) for r in c.execute("select code, unit_cost_usd from engines")}
    est = 0.0 if config.MOCK_MODE else sum(unit.get(code, 0) for code, _, _ in items)
    c.execute("update runs set total_count=%s, engine_codes=%s, est_cost_usd=%s where id=%s",
              (len(items), codes, est, run_id))
    log.info("run #%s: %d prompts x %d engines (default %d samples) = %d calls",
             run_id, len(prompts), len(codes), run["samples"], len(items))

    done = failed = 0
    cost = 0.0

    def save(code: str, p: dict, s: int, outcome) -> None:
        """Store one answer: outcome() returns (result, analysis) or raises."""
        nonlocal done, failed, cost
        try:
            res, an = outcome()
            rid = c.execute(
                """insert into responses (run_id, prompt_id, engine_code, sample_no, status,
                     answer_text, citations, raw, cost_usd, model)
                   values (%s,%s,%s,%s,'ok',%s,%s,%s,%s,%s) returning id""",
                (run_id, p["id"], code, s, res.text, Jsonb(res.citations), Jsonb(res.raw),
                 res.cost_usd + an.cost_usd, (res.raw or {}).get("model") or engines.model_of(eng[code])),
            ).fetchone()["id"]
            c.execute(
                """insert into analyses (response_id, own_mentioned, own_position, brands, own_cited,
                     sentiment, risk_level, risk_codes, risk_evidence, analyzer, products)
                   values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (rid, an.own_mentioned, an.own_position, Jsonb(an.brands), an.own_cited, an.sentiment,
                 an.risk_level, an.risk_codes, an.risk_evidence, an.analyzer, an.products),
            )
            done += 1
            cost += res.cost_usd + an.cost_usd
        except Exception as e:
            failed += 1
            log.warning("%s / prompt %s / sample %s failed: %s", code, p["id"], s, e)
            c.execute(
                """insert into responses (run_id, prompt_id, engine_code, sample_no, status, error, model)
                   values (%s,%s,%s,%s,'error',%s,%s)""",
                (run_id, p["id"], code, s, str(e)[:2000], engines.model_of(eng[code])),
            )

    canceled = False
    stop = Event()
    health = _Health()
    end = time.monotonic() + MAX_MINUTES * 60
    # Providers that ask one prompt on many engines mostly make us wait, so they get their own
    # threads (3: the most tasks a Honeyb account on starter credit may have open).
    with ThreadPoolExecutor(max_workers=config.CONCURRENCY) as pool, ThreadPoolExecutor(max_workers=3) as many_pool:
        singles, many = {}, {}  # future -> what it collects
        asks: dict[tuple[int, int], tuple[dict, list[dict]]] = {}  # (sample, prompt id) -> prompt, engines
        for code, p, s in items:
            if engines.takes_many(eng[code]):
                asks.setdefault((s, p["id"]), (p, []))[1].append(eng[code])
            else:
                singles[pool.submit(_work, eng[code], p, s, brands)] = (code, p, s)
        for (s, _), (p, rows) in sorted(asks.items(), key=lambda x: x[0]):  # all first samples, then the second...
            for group in engines.groups(rows):
                many[many_pool.submit(_work_many, group, p["text"], brands, stop, health)] = (p, s)

        while singles or many:
            finished, _ = wait([*singles, *many], timeout=10, return_when=FIRST_COMPLETED)
            for fut in finished:
                if fut in many:
                    p, s = many.pop(fut)
                    for code, res in fut.result().items():
                        if isinstance(res, Exception):
                            save(code, p, s, lambda e=res: _raise(e))
                        else:  # collected; analysis runs in the normal pool
                            singles[pool.submit(_analyze, res, brands)] = (code, p, s)
                else:
                    save(*singles.pop(fut), fut.result)
            if many and time.monotonic() > end and not stop.is_set():
                log.warning("run #%s: time limit reached, the remaining web screens are given up", run_id)
                stop.set()  # they end as failed right away; what was collected is still scored
            status = c.execute(
                "update runs set done_count=%s, failed_count=%s, cost_usd=%s where id=%s returning status",
                (done, failed, cost, run_id),
            ).fetchone()["status"]
            if status == "cancel_requested":
                canceled = True
                stop.set()
                for f in [*singles, *many]:
                    f.cancel()
                break

    score.compute(c, run_id)
    final = "canceled" if canceled else ("failed" if done == 0 else "done")
    why = "; ".join(str(e) for e in health.refused.values()) or None
    c.execute("update runs set status=%s, error=%s, finished_at=now() where id=%s", (final, why, run_id))
    audit(c, "worker", f"run.{final}", {"run_id": run_id, "done": done, "failed": failed, "cost_usd": round(cost, 4)})
    log.info("run #%s %s: ok=%d failed=%d cost=$%.4f", run_id, final, done, failed, cost)
