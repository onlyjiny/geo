"""Site AI-readiness audit (requirements §4.8, FR-AUD-01·02·03·04·05·09·10).

Rule-based checks only, no LLM: technical access (robots.txt for AI crawlers, access with AI
crawler user agents, server-rendered text, meta, llms.txt, sitemap) and structured data
(Schema.org JSON-LD / microdata). Content fitness and trust signals (LLM-graded) come later,
so readiness is the weighted score of the two groups that exist:

    readiness = (0.30 * technical + 0.15 * structured) / 0.45

Pages: the own brand's home page, own pages that AI answers cited, then sitemap pages, at most
MAX_PAGES. Page weight (importance): home 3, cited 2, sitemap 1.
"""
from __future__ import annotations

import json
import logging
import re
import time
import urllib.robotparser
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from xml.etree import ElementTree

import httpx
from psycopg.types.json import Jsonb

log = logging.getLogger(__name__)

MAX_PAGES = 30
MAX_CITED = 15
TIMEOUT = httpx.Timeout(15.0, connect=10.0)
UA = "Mozilla/5.0 (compatible; GEO-Admin-SiteAudit/1.0; AI readiness check)"
GROUP_WEIGHTS = {"technical": 30, "structured": 15}  # of the GEO Score's 20-point readiness: 45% so far

# AI crawlers. "search": fetches pages to answer users (matters for being cited);
# "training": collects model training data (blocking it is a policy choice).
BOTS = [
    ("OAI-SearchBot", "search", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot"),
    ("ChatGPT-User", "search", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot"),
    ("PerplexityBot", "search", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)"),
    ("Claude-SearchBot", "search", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)"),
    ("Bingbot", "search", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36"),
    ("Googlebot", "search", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
    ("GPTBot", "training", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot"),
    ("ClaudeBot", "training", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"),
    ("Google-Extended", "training", None),  # robots.txt token only, never sent as a user agent
    ("Applebot-Extended", "training", None),
]
SEARCH_BOTS = [b for b in BOTS if b[1] == "search"]
TRAINING_BOTS = [b for b in BOTS if b[1] == "training"]

ORG_TYPES = {"Organization", "Corporation", "FinancialService", "BankOrCreditUnion", "LocalBusiness"}
CONTENT_TYPES = {
    "FinancialProduct", "InvestmentOrDeposit", "InvestmentFund", "BankAccount", "DepositAccount", "BrokerageAccount",
    "LoanOrCredit", "Product", "Service", "FAQPage", "QAPage", "Article", "NewsArticle", "BlogPosting", "HowTo",
    "WebPage", "AboutPage", "ContactPage", "CollectionPage", "ItemPage",
}

# id: (group, weight in group, severity when failing, title, recommendation)
CHECKS: dict[str, tuple[str, int, str, str, str]] = {
    "robots_search": ("technical", 20, "critical", "검색·답변용 AI 크롤러가 robots.txt에서 막혀 있음",
        "robots.txt에서 OAI-SearchBot·ChatGPT-User·PerplexityBot·Claude-SearchBot·Bingbot·Googlebot의 Disallow를 풀어 주세요. 막히면 AI 답변의 출처가 될 수 없습니다."),
    "robots_training": ("technical", 5, "low", "학습용 AI 크롤러가 robots.txt에서 막혀 있음",
        "GPTBot·ClaudeBot·Google-Extended·Applebot-Extended 차단은 정책 판단입니다. 학습 데이터 제공이 괜찮다면 허용을 검토하세요."),
    "ua_access": ("technical", 15, "critical", "AI 크롤러 이름으로 접속하면 거부되거나 내용이 비어 있음",
        "방화벽·봇 차단(WAF/CDN) 규칙이 AI 크롤러를 막고 있는지 확인하고, 검색·답변용 크롤러는 허용 목록에 넣으세요."),
    "http_ok": ("technical", 15, "high", "페이지를 정상으로 열 수 없음 (오류·로그인 이동)",
        "AI가 인용할 페이지는 로그인 없이 200 응답으로 열려야 합니다."),
    "meta_robots": ("technical", 5, "high", "noindex·nosnippet 등으로 검색·인용이 막혀 있음",
        "인용되기를 원하는 페이지에서는 meta robots / X-Robots-Tag의 noindex·nosnippet을 빼세요."),
    "ssr_text": ("technical", 20, "high", "JavaScript 없이 본문이 거의 보이지 않음",
        "AI 크롤러 대부분은 JavaScript를 실행하지 않습니다. 핵심 본문은 서버에서 HTML로 내려 주세요(SSR·정적 생성)."),
    "meta_tags": ("technical", 10, "medium", "title·description·canonical·lang 중 빠진 것이 있음",
        "페이지마다 고유한 title, meta description, canonical, html lang을 넣으세요."),
    "llms_txt": ("technical", 5, "low", "llms.txt가 없거나 형식이 맞지 않음",
        "사이트 루트에 /llms.txt를 두고 '# 회사명' 제목, 요약, 주요 페이지 링크 목록을 Markdown으로 적으세요."),
    "sitemap": ("technical", 5, "medium", "사이트맵을 찾을 수 없음",
        "/sitemap.xml을 만들고 robots.txt에 'Sitemap:' 줄로 알려 주세요."),
    "sd_present": ("structured", 30, "high", "구조화 데이터(Schema.org)가 없음",
        "JSON-LD로 페이지 내용에 맞는 Schema.org 타입(FinancialProduct, FAQPage, Article 등)을 넣으세요."),
    "sd_valid": ("structured", 15, "medium", "JSON-LD를 해석할 수 없음 (문법 오류)",
        "JSON-LD 블록의 JSON 문법 오류를 고치세요. Google 리치 결과 테스트나 Schema.org Validator로 확인할 수 있습니다."),
    "sd_org": ("structured", 25, "high", "홈페이지에 회사 정보(Organization) 구조화 데이터가 없거나 불완전함",
        "홈페이지에 Organization(또는 FinancialService) JSON-LD를 name·url·logo·sameAs와 함께 넣으세요."),
    "sd_content": ("structured", 20, "medium", "페이지 내용 유형(상품·FAQ·기사 등) 구조화 데이터가 없음",
        "상품 페이지는 FinancialProduct/InvestmentOrDeposit, 안내 페이지는 FAQPage, 소식은 Article 등으로 표시하세요."),
    "sd_breadcrumb": ("structured", 10, "low", "하위 페이지에 BreadcrumbList가 없음",
        "하위 페이지에 BreadcrumbList를 넣어 사이트 안 위치를 알려 주세요."),
}
SEVERITY_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3}


# ---------------------------------------------------------------------------
# HTML parsing (standard library only)
# ---------------------------------------------------------------------------
class _Page(HTMLParser):
    SKIP = {"script", "style", "noscript", "template", "svg"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.text: list[str] = []
        self.title = ""
        self.meta: dict[str, str] = {}
        self.canonical = ""
        self.lang = ""
        self.jsonld: list[str] = []
        self.itemtypes: list[str] = []
        self._skip = 0
        self._in_title = False
        self._jsonld: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "html" and a.get("lang"):
            self.lang = a["lang"]
        if tag == "title":
            self._in_title = True
        if tag == "meta":
            key = (a.get("name") or a.get("property") or "").lower()
            if key:
                self.meta[key] = a.get("content", "")
        if tag == "link" and "canonical" in a.get("rel", "").lower().split():
            self.canonical = a.get("href", "")
        if "itemtype" in a:
            self.itemtypes += [t.rstrip("/").rsplit("/", 1)[-1] for t in a["itemtype"].split()]
        if tag == "script" and "ld+json" in a.get("type", "").lower():
            self._jsonld = []
        if tag in self.SKIP:
            self._skip += 1

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag == "script" and self._jsonld is not None:
            self.jsonld.append("".join(self._jsonld))
            self._jsonld = None
        if tag in self.SKIP and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if self._jsonld is not None:
            self._jsonld.append(data)
        elif self._in_title:
            self.title += data
        elif not self._skip:
            self.text.append(data)


def _types(node, out: set[str]) -> None:
    """Collect @type values from a JSON-LD value, including @graph and nested objects."""
    if isinstance(node, list):
        for n in node:
            _types(n, out)
    elif isinstance(node, dict):
        t = node.get("@type")
        for x in t if isinstance(t, list) else [t] if t else []:
            out.add(str(x).rsplit("/", 1)[-1])
        for v in node.values():
            if isinstance(v, (list, dict)):
                _types(v, out)


def _find(node, types: set[str]) -> list[dict]:
    found: list[dict] = []
    if isinstance(node, list):
        for n in node:
            found += _find(n, types)
    elif isinstance(node, dict):
        t = node.get("@type")
        if set(t if isinstance(t, list) else [t]) & types:
            found.append(node)
        for v in node.values():
            if isinstance(v, (list, dict)):
                found += _find(v, types)
    return found


# ---------------------------------------------------------------------------
# Fetching
# ---------------------------------------------------------------------------
@dataclass
class Fetched:
    url: str
    status: int | None = None
    final_url: str = ""
    html: str = ""
    headers: dict = field(default_factory=dict)
    error: str | None = None


def fetch(client: httpx.Client, url: str, ua: str = UA) -> Fetched:
    try:
        r = client.get(url, headers={"User-Agent": ua, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
                                     "Accept-Language": "ko-KR,ko;q=0.9"})
        ctype = r.headers.get("content-type", "")
        body = r.text if ("html" in ctype or "xml" in ctype or "text" in ctype or not ctype) else ""
        return Fetched(url, r.status_code, str(r.url), body[:3_000_000], dict(r.headers))
    except httpx.HTTPError as e:
        return Fetched(url, None, "", "", {}, f"{type(e).__name__}: {e}"[:300])


def visible_text(html: str) -> str:
    p = _Page()
    try:
        p.feed(html)
    except Exception:  # malformed HTML: use what was parsed
        pass
    return re.sub(r"\s+", " ", " ".join(p.text)).strip()


# ---------------------------------------------------------------------------
# Site-level inputs
# ---------------------------------------------------------------------------
@dataclass
class Site:
    base: str  # https://host
    robots_status: int | None = None
    robots_txt: str = ""
    robots: urllib.robotparser.RobotFileParser | None = None
    sitemaps: list[str] = field(default_factory=list)
    sitemap_urls: list[str] = field(default_factory=list)
    llms_status: int | None = None
    llms_ok: bool = False
    llms_note: str = ""
    ua_tests: list[dict] = field(default_factory=list)

    def allowed(self, bot: str, url: str) -> bool:
        return True if self.robots is None else self.robots.can_fetch(bot, url)


def load_site(client: httpx.Client, base: str) -> Site:
    s = Site(base)
    r = fetch(client, base + "/robots.txt")
    s.robots_status = r.status
    if r.status == 200 and r.html.strip():
        s.robots_txt = r.html[:200_000]
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(s.robots_txt.splitlines())
        s.robots = rp
        s.sitemaps = [m.group(1).strip() for m in re.finditer(r"(?im)^\s*sitemap\s*:\s*(\S+)", s.robots_txt)]
    elif r.status in (401, 403):
        rp = urllib.robotparser.RobotFileParser()
        rp.disallow_all = True  # same rule crawlers follow
        s.robots = rp
    # Sitemap: listed in robots.txt, else the usual place. Follow one level of sitemap index.
    for sm in (s.sitemaps or [base + "/sitemap.xml"])[:3]:
        urls = _sitemap_urls(client, sm, depth=0)
        if urls:
            if sm not in s.sitemaps:
                s.sitemaps.append(sm)
            s.sitemap_urls += urls
        if len(s.sitemap_urls) >= 500:
            break
    l = fetch(client, base + "/llms.txt")
    s.llms_status = l.status
    if l.status == 200 and l.html.strip():
        body = l.html.lstrip("﻿").strip()
        has_h1 = body.startswith("# ")
        links = len(re.findall(r"\[[^\]]+\]\([^)]+\)", body))
        s.llms_ok = has_h1 and links > 0
        s.llms_note = f"제목(# ) {'있음' if has_h1 else '없음'}, 링크 {links}개"
    return s


def _sitemap_urls(client: httpx.Client, url: str, depth: int) -> list[str]:
    r = fetch(client, url)
    if r.status != 200 or not r.html.strip():
        return []
    try:
        root = ElementTree.fromstring(r.html.encode("utf-8", "ignore"))
    except ElementTree.ParseError:
        return []
    locs = [e.text.strip() for e in root.iter() if e.tag.endswith("loc") and e.text]
    if root.tag.endswith("sitemapindex"):
        if depth > 0:
            return []
        out: list[str] = []
        for child in locs[:3]:
            out += _sitemap_urls(client, child, depth + 1)
            if len(out) >= 500:
                break
        return out
    return locs[:500]


def ua_tests(client: httpx.Client, url: str) -> list[dict]:
    """Open the page as each AI crawler and compare with a normal request (FR-AUD-02)."""
    base = fetch(client, url)
    base_len = len(visible_text(base.html)) if base.status == 200 else 0
    out = []
    for name, kind, ua in BOTS:
        if not ua:
            continue
        time.sleep(0.3)
        r = fetch(client, url, ua)
        n = len(visible_text(r.html)) if r.status == 200 else 0
        ok = r.status == 200 and (base_len == 0 or n >= 0.5 * base_len)
        out.append({"bot": name, "kind": kind, "status": r.status, "text_chars": n, "base_chars": base_len,
                    "ok": ok, "error": r.error})
    return out


# ---------------------------------------------------------------------------
# Page checks: each returns a score in [0, 1] (None = does not apply) and a short detail
# ---------------------------------------------------------------------------
def check_page(site: Site, f: Fetched, is_home: bool) -> tuple[dict, dict]:
    checks: dict[str, dict] = {}
    info: dict = {"status": f.status, "final_url": f.final_url, "error": f.error}

    def put(cid: str, score: float | None, detail: str) -> None:
        checks[cid] = {"score": None if score is None else round(max(0.0, min(1.0, score)), 3), "detail": detail}

    url = f.final_url or f.url
    s_ok = [b[0] for b in SEARCH_BOTS if site.allowed(b[0], url)]
    t_ok = [b[0] for b in TRAINING_BOTS if site.allowed(b[0], url)]
    blocked_s = [b[0] for b in SEARCH_BOTS if b[0] not in s_ok]
    blocked_t = [b[0] for b in TRAINING_BOTS if b[0] not in t_ok]
    put("robots_search", len(s_ok) / len(SEARCH_BOTS), "모두 허용" if not blocked_s else "차단: " + ", ".join(blocked_s))
    put("robots_training", len(t_ok) / len(TRAINING_BOTS), "모두 허용" if not blocked_t else "차단: " + ", ".join(blocked_t))

    login = bool(re.search(r"(login|signin|sso|auth)", urlparse(f.final_url).path, re.I)) if f.final_url else False
    ok = f.status == 200 and not login
    put("http_ok", 1.0 if ok else 0.0,
        f"HTTP {f.status}" + (" · 로그인 화면으로 이동" if login else "") if f.status else (f.error or "응답 없음"))
    if not ok:
        info["text_chars"] = 0
        return checks, info

    p = _Page()
    try:
        p.feed(f.html)
    except Exception:
        pass
    text = re.sub(r"\s+", " ", " ".join(p.text)).strip()
    info.update(title=p.title.strip()[:200], text_chars=len(text), html_bytes=len(f.html.encode("utf-8", "ignore")))

    robots_meta = " ".join([p.meta.get("robots", ""), p.meta.get("googlebot", ""),
                            str(f.headers.get("x-robots-tag", ""))]).lower()
    bad = [w for w in ("noindex", "nosnippet", "none") if re.search(rf"\b{w}\b", robots_meta)]
    put("meta_robots", 0.0 if bad else 1.0, "문제 없음" if not bad else "지정됨: " + ", ".join(bad))

    n = len(text)
    put("ssr_text", 1.0 if n >= 500 else 0.5 if n >= 150 else 0.0, f"JS 없이 보이는 글자 {n:,}자")

    have = {"title": bool(p.title.strip()), "description": bool(p.meta.get("description", "").strip()),
            "canonical": bool(p.canonical), "lang": bool(p.lang)}
    missing = [k for k, v in have.items() if not v]
    put("meta_tags", sum(have.values()) / len(have), "모두 있음" if not missing else "없음: " + ", ".join(missing))

    # Structured data
    types: set[str] = set(p.itemtypes)
    parsed, broken = [], 0
    for block in p.jsonld:
        try:
            data = json.loads(block)
            parsed.append(data)
            _types(data, types)
        except (ValueError, TypeError):
            broken += 1
    info["schema_types"] = sorted(types)
    present = bool(parsed or p.itemtypes)
    put("sd_present", 1.0 if present else 0.0,
        ("JSON-LD " + str(len(parsed)) + "개" if parsed else "") + (" · microdata" if p.itemtypes else "") if present else "없음")
    put("sd_valid", None if not p.jsonld else (len(p.jsonld) - broken) / len(p.jsonld),
        "해당 없음" if not p.jsonld else ("모두 정상" if not broken else f"{broken}개 블록 해석 실패"))
    if is_home:
        orgs = _find(parsed, ORG_TYPES)
        if not orgs and not (set(p.itemtypes) & ORG_TYPES):
            put("sd_org", 0.0, "Organization 없음")
        elif orgs:
            props = ["name", "url", "logo", "sameAs"]
            best = max(orgs, key=lambda o: sum(bool(o.get(k)) for k in props))
            have_p = [k for k in props if best.get(k)]
            put("sd_org", 0.4 + 0.6 * len(have_p) / len(props),
                "속성: " + ", ".join(have_p) + ("" if len(have_p) == len(props) else " (없음: " + ", ".join(k for k in props if k not in have_p) + ")"))
        else:
            put("sd_org", 0.6, "microdata Organization (속성 확인 안 함)")
    else:
        put("sd_org", None, "홈페이지만 확인")
    content = sorted(types & CONTENT_TYPES)
    if is_home:  # the home page is judged by sd_org
        put("sd_content", None, "홈페이지는 회사 정보로 평가")
    else:
        put("sd_content", 1.0 if content else 0.0, ", ".join(content) if content else "내용 유형 없음")
    put("sd_breadcrumb", None if is_home else (1.0 if "BreadcrumbList" in types else 0.0),
        "홈페이지는 제외" if is_home else ("있음" if "BreadcrumbList" in types else "없음"))
    return checks, info


def site_checks(site: Site) -> dict[str, dict]:
    """Checks that belong to the site, not a page. Applied with the home page's weight."""
    out = {}
    search = [t for t in site.ua_tests if t["kind"] == "search"] or site.ua_tests
    if search:
        ok = [t for t in search if t["ok"]]
        bad = [f"{t['bot']}({t['status'] or '오류'})" for t in search if not t["ok"]]
        out["ua_access"] = {"score": round(len(ok) / len(search), 3),
                            "detail": "모두 정상" if not bad else "거부·빈 응답: " + ", ".join(bad)}
    out["llms_txt"] = {"score": 1.0 if site.llms_ok else 0.3 if site.llms_status == 200 else 0.0,
                       "detail": site.llms_note or (f"/llms.txt HTTP {site.llms_status}" if site.llms_status else "응답 없음")}
    out["sitemap"] = {"score": 1.0 if site.sitemap_urls else 0.0,
                      "detail": f"URL {len(site.sitemap_urls):,}개 ({', '.join(site.sitemaps[:2])})" if site.sitemap_urls else "찾지 못함"}
    return out


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------
def aggregate(pages: list[dict], site: dict[str, dict]) -> tuple[dict[str, float | None], dict[str, float | None]]:
    """Check score = page-weighted mean over pages where it applies; group score = weighted mean of checks."""
    check_scores: dict[str, float | None] = {}
    for cid in CHECKS:
        if cid in site:
            check_scores[cid] = site[cid]["score"]
            continue
        num = den = 0.0
        for p in pages:
            c = p["checks"].get(cid)
            if c and c["score"] is not None:
                num += p["weight"] * c["score"]
                den += p["weight"]
        check_scores[cid] = num / den if den else None
    groups: dict[str, float | None] = {}
    for g in GROUP_WEIGHTS:
        items = [(CHECKS[c][1], s) for c, s in check_scores.items() if CHECKS[c][0] == g and s is not None]
        w = sum(i[0] for i in items)
        groups[g] = 100 * sum(i[0] * i[1] for i in items) / w if w else None
    return check_scores, groups


def readiness_of(groups: dict[str, float | None]) -> float | None:
    items = [(GROUP_WEIGHTS[g], v) for g, v in groups.items() if v is not None]
    w = sum(i[0] for i in items)
    return sum(i[0] * i[1] for i in items) / w if w else None


def issues_of(pages: list[dict], site: dict[str, dict], check_scores: dict) -> list[dict]:
    """FR-AUD-09: one issue per failing check, with affected pages and the readiness points it costs."""
    out = []
    for cid, score in check_scores.items():
        if score is None or score >= 0.999:
            continue
        group, w, sev, title, rec = CHECKS[cid]
        gw = sum(CHECKS[c][1] for c, s in check_scores.items() if CHECKS[c][0] == group and s is not None)
        total = sum(GROUP_WEIGHTS[g] for g in GROUP_WEIGHTS if any(CHECKS[c][0] == g and s is not None for c, s in check_scores.items()))
        impact = 100 * (GROUP_WEIGHTS[group] / total) * (w / gw) * (1 - score) if gw and total else 0.0
        if cid in site:
            affected, examples = 0, []
            detail = site[cid]["detail"]
        else:
            bad = [p for p in pages if (p["checks"].get(cid) or {}).get("score") is not None and p["checks"][cid]["score"] < 0.999]
            affected = len(bad)
            examples = [{"url": p["url"], "detail": p["checks"][cid]["detail"]} for p in bad[:5]]
            detail = examples[0]["detail"] if examples else ""
        if score >= 0.9:  # mostly fine: one level milder
            sev = {"critical": "high", "high": "medium", "medium": "low", "low": "low"}[sev]
        out.append({"check_id": cid, "group_name": group, "severity": sev, "title": title, "recommendation": rec,
                    "pages": affected, "detail": detail, "examples": examples, "impact": round(impact, 2),
                    "score": round(score, 3)})
    out.sort(key=lambda i: (SEVERITY_ORDER[i["severity"]], -i["impact"]))
    return out


# ---------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------
def _norm(u: str) -> str:
    u = u.split("#", 1)[0]
    return u[:-1] if u.endswith("/") and urlparse(u).path not in ("", "/") else u


def own_domains(c) -> list[str]:
    row = c.execute("select domains from brands where project_id = 1 and is_own limit 1").fetchone()
    return [d.strip().lower().removeprefix("www.") for d in (row or {}).get("domains") or [] if d.strip()]


def cited_pages(c, domains: list[str]) -> list[tuple[str, int]]:
    rows = c.execute(
        """
        select x->>'url' as url, count(*)::int as n
        from responses r cross join lateral jsonb_array_elements(r.citations) x
        where r.status = 'ok' and x->>'url' like 'http%%'
          and regexp_replace(lower(coalesce(nullif(x->>'domain', ''), split_part(split_part(x->>'url', '://', 2), '/', 1))), '^www\\.', '')
              = any(%s)
        group by 1 order by 2 desc limit %s
        """,
        (domains, MAX_CITED * 3),
    ).fetchall()
    seen, out = set(), []
    for r in rows:
        u = _norm(r["url"].split("?", 1)[0])
        if u not in seen:
            seen.add(u)
            out.append((u, r["n"]))
    return out[:MAX_CITED]


def resolve_base(client: httpx.Client, domain: str) -> str:
    for cand in (f"https://{domain}", f"https://www.{domain}", f"http://{domain}"):
        r = fetch(client, cand + "/")
        if r.status and r.status < 500:
            u = urlparse(r.final_url or cand)
            return f"{u.scheme}://{u.netloc}"
    return f"https://{domain}"


def run_audit(c, audit_id: int, site_url: str | None = None) -> None:
    started = time.time()
    with httpx.Client(timeout=TIMEOUT, follow_redirects=True, verify=True) as client:
        if site_url:  # explicit site (CLI), e.g. a staging host
            u = urlparse(site_url)
            base = f"{u.scheme}://{u.netloc}"
            domains = [u.hostname or ""]
        else:
            domains = own_domains(c)
            if not domains:
                raise RuntimeError("자사 브랜드에 도메인이 없습니다. 설정 › 브랜드 엔터티에서 도메인을 넣어 주세요.")
            base = resolve_base(client, domains[0])
        host = urlparse(base).hostname or ""
        log.info("audit #%s: %s", audit_id, base)
        site = load_site(client, base)

        # Pages: home (3) → own pages cited in answers (2) → sitemap (1)
        targets: dict[str, dict] = {}
        def add(url: str, source: str, weight: float, cited: int = 0) -> None:
            u = _norm(url)
            h = (urlparse(u).hostname or "").removeprefix("www.")
            if h != host.removeprefix("www.") and h not in domains:
                return
            if u not in targets and len(targets) < MAX_PAGES:
                targets[u] = {"url": u, "source": source, "weight": weight, "cited": cited}
        add(base + "/", "home", 3)
        for u, n in ([] if site_url else cited_pages(c, domains)):
            add(u, "cited", 2, n)
        for u in site.sitemap_urls:
            add(u, "sitemap", 1)

        site.ua_tests = ua_tests(client, base + "/")
        home = _norm(base + "/")

        def one(t: dict) -> dict:
            f = fetch(client, t["url"])
            checks, info = check_page(site, f, t["url"] == home)
            return {**t, "checks": checks, **info}

        with ThreadPoolExecutor(max_workers=4) as pool:
            pages = list(pool.map(one, targets.values()))

    sc = site_checks(site)
    check_scores, groups = aggregate(pages, sc)
    readiness = readiness_of(groups)
    issues = issues_of(pages, sc, check_scores)
    site_info = {
        "base": base, "domains": domains,
        "robots": {"status": site.robots_status, "found": bool(site.robots_txt), "sitemaps": site.sitemaps[:5],
                   "bots": [{"bot": b[0], "kind": b[1], "allowed": site.allowed(b[0], base + "/")} for b in BOTS]},
        "ua_tests": site.ua_tests,
        "llms": {"status": site.llms_status, "ok": site.llms_ok, "note": site.llms_note},
        "sitemap_urls": len(site.sitemap_urls),
        "checks": {k: {"score": v, "group": CHECKS[k][0], "title": CHECKS[k][3]} for k, v in check_scores.items()},
        "coverage": [g for g, v in groups.items() if v is not None],
        "seconds": round(time.time() - started, 1),
    }
    for p in pages:
        c.execute(
            """insert into audit_pages (audit_id, url, source, weight, cited, status, final_url, title, text_chars,
                                        schema_types, checks, error)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (audit_id, p["url"], p["source"], p["weight"], p["cited"], p.get("status"), p.get("final_url"),
             p.get("title"), p.get("text_chars"), p.get("schema_types") or [], Jsonb(p["checks"]), p.get("error")),
        )
    for i in issues:
        c.execute(
            """insert into audit_issues (audit_id, check_id, group_name, severity, title, detail, recommendation,
                                         pages, impact, examples)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (audit_id, i["check_id"], i["group_name"], i["severity"], i["title"], i["detail"], i["recommendation"],
             i["pages"], i["impact"], Jsonb(i["examples"])),
        )
    c.execute(
        """update audits set status = 'done', finished_at = now(), base_url = %s, pages = %s, readiness = %s,
                  technical = %s, structured = %s, site = %s where id = %s""",
        (base, len(pages), readiness, groups.get("technical"), groups.get("structured"), Jsonb(site_info), audit_id),
    )
    log.info("audit #%s done: %d pages, readiness %s, %d issues", audit_id, len(pages),
             None if readiness is None else round(readiness, 1), len(issues))


def create(c, by: str) -> int:
    return c.execute("insert into audits (project_id, requested_by) values (1, %s) returning id", (by,)).fetchone()["id"]


def process(c, audit_id: int, site_url: str | None = None) -> None:
    row = c.execute(
        "update audits set status = 'running', started_at = now() where id = %s and status = 'queued' returning id",
        (audit_id,),
    ).fetchone()
    if not row:
        log.info("audit #%s is not queued; nothing to do", audit_id)
        return
    try:
        run_audit(c, audit_id, site_url)
        c.execute("insert into audit_log (actor, action, detail) values ('worker', 'audit.done', %s)",
                  (Jsonb({"audit_id": audit_id}),))
    except Exception as e:
        log.exception("audit failed")
        c.execute("update audits set status = 'failed', error = %s, finished_at = now() where id = %s",
                  (str(e)[:2000], audit_id))


def latest_readiness(c, project_id: int = 1) -> dict | None:
    """Most recent finished audit; its readiness enters the GEO Score of runs scored after it."""
    return c.execute(
        """select id, readiness::float as readiness from audits
           where project_id = %s and status = 'done' and readiness is not null
           order by finished_at desc limit 1""",
        (project_id,),
    ).fetchone()


def due(c, days: int) -> bool:
    row = c.execute(
        """select 1 from audits where project_id = 1 and (status in ('queued','running')
           or (status = 'done' and finished_at > now() - make_interval(days => %s))) limit 1""",
        (days,),
    ).fetchone()
    return row is None
