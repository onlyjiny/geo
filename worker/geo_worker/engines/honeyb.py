"""Web-screen answers via Honeyb (app.honeyb.ai/api/platform/v1), raw mode.

Every question is sent on its own: one task = one prompt, asked on several engines. Honeyb does not
say whether prompts of one task share a conversation, so they are never put together; engines are
different services and cannot influence each other. Requests are spaced evenly to stay under the
hourly limit. Failed answers are missing from the results and are not charged. Google AI Overviews
use the separate SERP endpoint because it tells "Google showed none" (an empty answer) apart from a
failed read; a task does not.
"""
import time
import uuid
from datetime import datetime, timezone
from threading import Event, Lock

import httpx

from .. import config
from .base import AccountError, EngineResult, FinalError, NoAnswerShown, cite, dedupe

BASE = "https://app.honeyb.ai/api/platform/v1"
ENGINES = {  # adapter -> Honeyb engine slug
    "chatgpt_web": "chatgpt",
    "gemini_web": "gemini",
    "perplexity_web": "perplexity",
    "google_aimode_web": "google_ai_mode",
    "copilot_web": "copilot",
    "naver_briefing_web": "naver_ai_briefing",
    "naver_aimode_web": "naver_ai_mode",
}
UNIT_COST = {  # USD per delivered answer, price list 2026-12-v11
    "chatgpt_web": 0.0011, "gemini_web": 0.0011, "perplexity_web": 0.0055, "google_aimode_web": 0.0011,
    "google_aio_web": 0.0025, "copilot_web": 0.0011,
    "naver_briefing_web": 0.0011, "naver_aimode_web": 0.0011,
}
SPACING = 1.5          # seconds between any two requests: 2,400 an hour, the limit is 3,000
DEADLINE = 45 * 60     # a task may wait 30 minutes in Honeyb's queue before it starts
TASK_POLL = 20
AIO_POLL = 60          # an AI Overview takes 2-4 minutes

_pace_lock = Lock()
_next_at = 0.0


class _Clock:
    """Waits that end early when the run is stopped or the time is up."""

    def __init__(self, stop: Event | None):
        self.stop = stop or Event()
        self.end = time.monotonic() + DEADLINE

    def sleep(self, seconds: float, what: str) -> None:
        if time.monotonic() + seconds > self.end:
            raise FinalError(f"Honeyb: {what} 대기 시간 초과")
        self.pause(seconds)
        self.end -= seconds

    def pause(self, seconds: float) -> None:
        """A wait Honeyb asked for; it does not use up the time the answer itself may take."""
        self.end += seconds
        if self.stop.wait(seconds):
            raise FinalError("수집이 중단되었습니다 (취소 또는 실행 시간 초과)")

    def turn(self) -> None:
        """Wait for this request's turn, so that all threads together keep an even pace."""
        global _next_at
        with _pace_lock:
            now = time.monotonic()
            at = max(now, _next_at)
            _next_at = at + SPACING
        self.pause(at - now)


def _nightly(after: int) -> bool:
    """ChatGPT, Gemini and the Google engines are refused around 02:00-02:15 UTC (11:00 in Korea).
    Otherwise engine_unavailable means the engine is down, always with Retry-After 1800."""
    now = datetime.now(timezone.utc)
    return after != 1800 or 90 <= now.hour * 60 + now.minute <= 150


def _call(clock: _Clock, method: str, path: str, **kw) -> dict:
    """One request; waits out rate limits and short outages. Submits carry an Idempotency-Key, so
    sending them again never runs or charges twice."""
    headers = {"Authorization": f"Bearer {config.HONEYB_API_KEY or ''}"}
    if method == "POST":
        headers["Idempotency-Key"] = str(uuid.uuid4())
    glitches = waits = 0
    while True:
        clock.turn()
        try:
            r = httpx.request(method, BASE + path, headers=headers, timeout=httpx.Timeout(60.0, connect=15.0), **kw)
        except httpx.HTTPError as e:
            glitches += 1
            if glitches > 4:
                raise RuntimeError(f"Honeyb 연결 실패: {type(e).__name__}") from None
            clock.sleep(5 * glitches, "연결")
            continue
        try:
            body = r.json()
        except ValueError:
            body = {}
        if not isinstance(body, dict):
            body = {}
        if r.status_code < 400:
            if not body:
                raise RuntimeError("Honeyb returned a non-JSON response")
            return body
        code = body.get("error") or ""
        msg = f"Honeyb HTTP {r.status_code} {code}: {body.get('message') or r.text[:200]}"
        try:
            after = max(1, int(r.headers.get("Retry-After", "")))
        except ValueError:
            after = 30
        if code == "starter_limit" and body.get("limit") == "concurrent_tasks":
            clock.sleep(after, "작업 순서")  # 3 open tasks on starter credit
        elif waits < 5 and after <= 3600 and (
            r.status_code == 429 or (code == "engine_unavailable" and _nightly(after))
        ):
            waits += 1
            clock.pause(after + 5)
        elif r.status_code >= 500 and code != "engine_unavailable" and after <= 60:
            glitches += 1
            if glitches > 4:
                raise RuntimeError(msg)
            clock.sleep(after if "Retry-After" in r.headers else 5 * glitches, "서버 오류")
        elif r.status_code in (401, 402) or code == "starter_limit":  # bad key, no credit, trial used up
            raise AccountError(msg)
        else:  # engine paused, invalid request: trying again will not help
            raise FinalError(msg)


def _pages(clock: _Clock, task: str) -> tuple[list[dict], dict[str, list[dict]]]:
    results, page = [], 1
    while True:
        d = _call(clock, "GET", f"/tasks/{task}/results", params={"page": page, "pageSize": 200})
        results += d.get("data") or []
        if not d.get("data") or len(results) >= (d.get("total") or 0):
            break
        page += 1
    cites: dict[str, list[dict]] = {}
    cursor = None
    while True:
        params = {"pageSize": 200, **({"cursor": cursor} if cursor else {})}
        d = _call(clock, "GET", f"/tasks/{task}/citations", params=params)
        for c in d.get("data") or []:
            cites.setdefault(c.get("resultId"), []).append(c)
        cursor = d.get("nextCursor")
        if not cursor:
            return results, cites


def _missing(adapter: str, msg: str) -> Exception:
    # A task does not say whether the read failed or Naver simply showed no briefing for the query.
    if adapter == "naver_briefing_web":
        return NoAnswerShown(msg + " · AI 브리핑이 뜨지 않는 질문일 수 있음")
    return RuntimeError(msg)


def _read(adapters: list[str], task: dict, clock: _Clock) -> dict[str, EngineResult | Exception]:
    """The answers of a finished task, by adapter."""
    tid = task["id"]
    if task["status"] == "failed":  # nothing is charged
        msg = f"Honeyb 작업 실패: {task.get('error')} ({tid})"
        return {a: _missing(a, msg) for a in adapters}
    results, cites = _pages(clock, tid)
    rows = {r.get("engine"): r for r in results if (r.get("answer") or "").strip()}
    got = [a for a in adapters if ENGINES[a] in rows]
    # The task reports one total; share it out by list price.
    listed = sum(UNIT_COST[a] for a in got)
    settled = task.get("settledMicroUsd")
    rate = settled / 1e6 / listed if listed and settled is not None else 1.0
    out: dict[str, EngineResult | Exception] = {}
    for a in adapters:
        if a not in got:
            out[a] = _missing(a, f"Honeyb가 답변을 가져오지 못했습니다 (작업 {tid})")
            continue
        r = rows[ENGINES[a]]
        refs = sorted(cites.get(r["id"], []), key=lambda c: c.get("position") or 10**6)
        out[a] = EngineResult(
            r["answer"], dedupe([cite(c.get("url")) for c in refs]), UNIT_COST[a] * rate,
            {"task_id": tid, "location": (r.get("location") or {}).get("applied")},
        )
    return out


def _overview(d: dict) -> EngineResult:
    data = d.get("data")
    if d.get("status") != "completed" or not data:
        raise RuntimeError("Honeyb가 AI Overviews 내용을 읽지 못했습니다")
    cost = (d.get("chargedMicroUsd") or 0) / 1e6
    if not data.get("present"):  # no AI answer shown for this query: counts as "not mentioned"
        return EngineResult("", [], cost, {"no_ai_answer": True})
    refs = dedupe([cite(x.get("url"), x.get("title")) for x in data.get("references") or []])
    return EngineResult(data.get("text") or "", refs, cost, {})


def collect_many(adapters: list[str], prompt: str, brand: dict, stop: Event | None = None) -> dict:
    """Ask one prompt on several engines. adapter -> EngineResult, or the exception it failed with."""
    clock = _Clock(stop)
    out: dict[str, EngineResult | Exception] = {}
    page = task = None

    if "google_aio_web" in adapters:
        try:
            page = _call(clock, "POST", "/serp/google/ai-overview", json={
                "keyword": prompt, "location_code": config.DFS_LOCATION_CODE, "language_code": config.DFS_LANGUAGE_CODE,
            })["id"]
        except Exception as e:
            out["google_aio_web"] = e
    asked = [a for a in adapters if a in ENGINES]
    if asked:
        try:
            if not brand.get("domains"):
                raise FinalError("Honeyb는 자사 도메인이 필요합니다: 설정 › 브랜드 엔터티에서 도메인을 등록하세요")
            task = _call(clock, "POST", "/tasks", json={
                "brand": {"name": brand["name"], "url": brand["domains"][0]},
                "engines": [ENGINES[a] for a in asked],
                "prompts": [prompt],
                "mode": "raw",
                "location_code": config.DFS_LOCATION_CODE,
                "language": config.DFS_LANGUAGE_CODE,
                "skip_unavailable": True,  # one engine being down must not stop the others
            })
            down = [a for a in asked if ENGINES[a] in (task.get("skippedEngines") or [])]
            out.update({a: FinalError("Honeyb에서 이 엔진이 일시 중단되었습니다") for a in down})
            asked = [a for a in asked if a not in down]
        except Exception as e:
            out.update({a: e for a in asked})
            task = None

    page_at = time.monotonic() + AIO_POLL
    while page or task:
        try:
            clock.sleep(TASK_POLL if task else max(1, page_at - time.monotonic()), "답변")
        except FinalError as e:
            out.update({a: e for a in adapters if a not in out})
            break
        if task:
            try:
                task = _call(clock, "GET", f"/tasks/{task['id']}")
                if task.get("status") in ("completed", "failed"):
                    out.update(_read(asked, task, clock))
                    task = None
            except Exception as e:
                out.update({a: e for a in asked})
                task = None
        if page and time.monotonic() >= page_at:
            page_at = time.monotonic() + AIO_POLL
            try:
                d = _call(clock, "GET", f"/serp/google/ai-overview/{page}")
                if d.get("status") != "queued":
                    page = None
                    out["google_aio_web"] = _overview(d)
            except Exception as e:
                out["google_aio_web"] = e
                page = None
    return out
