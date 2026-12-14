"""Collection schedules (FR-SET-06 / FR-COL-01).

GitHub Actions calls `geo-worker tick` every hour. A schedule whose next_run_at has passed
starts an official (core) or reference (explore) run; then next_run_at moves forward.
Times are in KST. web/lib/schedule.ts computes the same next_run_at when a schedule is saved.
"""
import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .db import audit

KST = ZoneInfo("Asia/Seoul")
log = logging.getLogger("geo_worker")


def next_run(s: dict, after: datetime) -> datetime:
    """First time strictly after `after` that matches the schedule."""
    a = after.astimezone(KST)
    base = a.replace(hour=s["hour"], minute=0, second=0, microsecond=0)
    freq = s["frequency"]
    if freq == "daily":
        return base if base > a else base + timedelta(days=1)
    if freq == "monthly":
        y, m = a.year, a.month
        for _ in range(13):
            cand = base.replace(year=y, month=m, day=s["day_of_month"])
            if cand > a:
                return cand
            y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    # weekly / biweekly
    start = a
    if freq == "biweekly" and s.get("last_run_at"):
        start = max(a, s["last_run_at"].astimezone(KST) + timedelta(days=13))
    b = start.replace(hour=s["hour"], minute=0, second=0, microsecond=0)
    days = (s["weekday"] - b.isoweekday()) % 7
    cand = b + timedelta(days=days)
    return cand if cand > start else cand + timedelta(days=7)


def tick(c, now: datetime | None = None) -> list[int]:
    """Start every enabled schedule that is due. Returns the run ids started."""
    from . import runner  # avoid an import cycle

    now = now or datetime.now(KST)
    started = []
    for s in c.execute("select * from schedules where enabled order by set_type").fetchall():
        if s["next_run_at"] is None:  # first time: plan, don't run
            nxt = next_run(s, now)
            c.execute("update schedules set next_run_at=%s where id=%s", (nxt, s["id"]))
            log.info("schedule %s: first run planned at %s", s["set_type"], nxt)
            continue
        if s["next_run_at"] > now:
            continue
        try:
            run_id = runner.create_run(c, "scheduled", s["set_type"], s["set_type"] == "core", "schedule")
        except SystemExit as e:  # another run is active: try again next hour
            log.info("schedule %s due but skipped: %s", s["set_type"], e)
            continue
        nxt = next_run({**s, "last_run_at": now}, now)
        c.execute("update schedules set last_run_at=%s, last_run_id=%s, next_run_at=%s where id=%s",
                  (now, run_id, nxt, s["id"]))
        audit(c, "schedule", "schedule.start", {"set": s["set_type"], "run_id": run_id, "next": nxt.isoformat()})
        runner.process(run_id)
        started.append(run_id)
    if not started:
        log.info("no schedule due")
    return started
