"""Web-screen answers via Honeyb (app.honeyb.ai/api/platform/v1), raw mode.

One task asks many prompts on one engine, so the runner hands over a whole sample round at once
(collect_batch) instead of one prompt at a time. Failed answers are missing from the results and
are not charged. Google AI Overviews use the separate SERP endpoint because it tells "Google showed
none" (an empty answer) apart from a failed read; a task does not.
"""
import time
import uuid
from threading import Event

import httpx

from .. import config
from .base import EngineResult, FinalError, cite, dedupe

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
MAX_PROMPTS = 300      # per task
DEADLINE = 45 * 60     # a task may wait 30 minutes in Honeyb's queue before it starts
TASK_POLL = 15
AIO_POLL = 60          # many pages are read per round; keeps us under 3,000 requests an hour


class _Clock:
    """Waits that end early when the run is canceled or the time is up."""

    def __init__(self, stop: Event | None):
        self.stop = stop or Event()
        self.end = time.monotonic() + DEADLINE

    def sleep(self, seconds: float, what: str) -> None:
        if time.monotonic() + seconds > self.end:
            raise FinalError(f"Honeyb: {what} 대기 시간 초과")
        if self.stop.wait(seconds):
            raise FinalError("수집이 취소되었습니다")


def _call(clock: _Clock, method: str, path: str, **kw) -> dict:
    """One request; waits out rate limits and short outages. Submits carry an Idempotency-Key, so
    sending them again never runs or charges twice."""
    headers = {"Authorization": f"Bearer {config.HONEYB_API_KEY or ''}"}
    if method == "POST":
        headers["Idempotency-Key"] = str(uuid.uuid4())
    glitches = 0
    while True:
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
        if r.status_code == 429 or (code == "starter_limit" and body.get("limit") == "concurrent_tasks"):
            clock.sleep(after, "요청 한도")  # over the hourly limit, or 3 open tasks on starter credit
        elif r.status_code >= 500 and code != "engine_unavailable" and after <= 60:
            glitches += 1
            if glitches > 4:
                raise RuntimeError(msg)
            clock.sleep(after if "Retry-After" in r.headers else 5 * glitches, "서버 오류")
        else:  # bad key, no credit, engine paused, invalid request: trying again will not help
            raise FinalError(msg)


def _norm(s: str) -> str:
    return " ".join(s.split()).casefold()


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


def _task(adapter: str, prompts: list[str], brand: dict, clock: _Clock) -> dict[str, EngineResult | Exception]:
    slug = ENGINES[adapter]
    if not brand.get("domains"):
        raise FinalError("Honeyb는 자사 도메인이 필요합니다: 설정 › 브랜드 엔터티에서 도메인을 등록하세요")
    task = _call(clock, "POST", "/tasks", json={
        "brand": {"name": brand["name"], "url": brand["domains"][0]},
        "engines": [slug],
        "prompts": prompts,
        "mode": "raw",
        "location_code": config.DFS_LOCATION_CODE,
        "language": config.DFS_LANGUAGE_CODE,
    })
    tid = task["id"]
    while task.get("status") not in ("completed", "failed"):
        clock.sleep(TASK_POLL, f"작업 {tid}")
        task = _call(clock, "GET", f"/tasks/{tid}")
    if task["status"] == "failed":  # nothing is charged
        raise RuntimeError(f"Honeyb 작업 실패: {task.get('error')} ({tid})")
    results, cites = _pages(clock, tid)
    settled = task.get("settledMicroUsd")
    unit = settled / 1e6 / len(results) if results and settled is not None else UNIT_COST[adapter]
    found = {}
    for r in results:
        if not (r.get("answer") or "").strip():
            continue
        rows = sorted(cites.get(r["id"], []), key=lambda c: c.get("position") or 10**6)
        found[_norm(r["prompt"])] = EngineResult(
            r["answer"], dedupe([cite(c.get("url")) for c in rows]), unit,
            {"task_id": tid, "location": (r.get("location") or {}).get("applied")},
        )
    # A task does not say whether the read failed or Naver simply showed no briefing for the query.
    hint = ", AI 브리핑이 뜨지 않는 질문일 수 있음" if adapter == "naver_briefing_web" else ""
    missing = RuntimeError(f"Honeyb가 답변을 가져오지 못했습니다 (작업 {tid}{hint})")
    return {p: found.get(_norm(p), missing) for p in prompts}


def _ai_overviews(prompts: list[str], clock: _Clock) -> dict[str, EngineResult | Exception]:
    out: dict[str, EngineResult | Exception] = {}
    waiting: dict[str, str] = {}
    for p in prompts:
        try:
            waiting[p] = _call(clock, "POST", "/serp/google/ai-overview", json={
                "keyword": p, "location_code": config.DFS_LOCATION_CODE, "language_code": config.DFS_LANGUAGE_CODE,
            })["id"]
        except Exception as e:
            out[p] = e
    while waiting:
        try:
            clock.sleep(AIO_POLL, "AI Overviews")
        except FinalError as e:
            out.update({p: e for p in waiting})
            break
        for p, page in list(waiting.items()):
            try:
                d = _call(clock, "GET", f"/serp/google/ai-overview/{page}")
            except Exception as e:
                out[p] = e
                del waiting[p]
                continue
            if d.get("status") == "queued":
                continue
            del waiting[p]
            data = d.get("data")
            if d.get("status") != "completed" or not data:
                out[p] = RuntimeError("Honeyb가 AI Overviews 내용을 읽지 못했습니다")
                continue
            cost = (d.get("chargedMicroUsd") or 0) / 1e6
            if data.get("present"):
                refs = dedupe([cite(x.get("url"), x.get("title")) for x in data.get("references") or []])
                out[p] = EngineResult(data.get("text") or "", refs, cost, {})
            else:  # no AI answer shown for this query: counts as "not mentioned"
                out[p] = EngineResult("", [], cost, {"no_ai_answer": True})
    return out


def collect_batch(adapter: str, prompts: list[str], brand: dict, stop: Event | None = None) -> dict:
    """prompt -> EngineResult, or the exception that prompt failed with."""
    clock = _Clock(stop)
    if adapter == "google_aio_web":
        return _ai_overviews(prompts, clock)
    out: dict = {}
    for i in range(0, len(prompts), MAX_PROMPTS):
        out.update(_task(adapter, prompts[i:i + MAX_PROMPTS], brand, clock))
    return out
