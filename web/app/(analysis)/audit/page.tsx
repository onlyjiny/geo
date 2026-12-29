import Link from "next/link";
import { connection } from "next/server";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Gauge, HBars, Split, Tile } from "@/components/Charts";
import { AREA, OTHER } from "@/lib/chart";
import { LineChart } from "@/components/LineChart";
import { allowed } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dt, num } from "@/lib/format";
import { startAudit } from "./actions";

type SP = Promise<Record<string, string | string[] | undefined>>;
type Check = { score: number | null; detail: string };

/* Check order and labels (same ids as worker/geo_worker/site_audit.py CHECKS). */
const CHECKS: { id: string; short?: string; group: "technical" | "structured"; label: string; site?: boolean }[] = [
  { id: "robots_search", short: "검색 robots", group: "technical", label: "검색·답변 크롤러 robots 허용" },
  { id: "ua_access", group: "technical", label: "AI 크롤러 이름으로 접속", site: true },
  { id: "http_ok", short: "응답", group: "technical", label: "정상 응답 (200, 로그인 없음)" },
  { id: "ssr_text", short: "본문 노출", group: "technical", label: "JS 없이 본문 보임" },
  { id: "meta_tags", short: "메타", group: "technical", label: "title·description·canonical·lang" },
  { id: "meta_robots", short: "noindex", group: "technical", label: "noindex·nosnippet 없음" },
  { id: "robots_training", short: "학습 robots", group: "technical", label: "학습 크롤러 robots 허용" },
  { id: "llms_txt", group: "technical", label: "llms.txt", site: true },
  { id: "sitemap", group: "technical", label: "사이트맵", site: true },
  { id: "sd_present", short: "구조화", group: "structured", label: "구조화 데이터 있음" },
  { id: "sd_org", short: "Org", group: "structured", label: "홈 Organization (name·url·logo·sameAs)" },
  { id: "sd_content", short: "내용 유형", group: "structured", label: "내용 유형 (상품·FAQ·기사 등)" },
  { id: "sd_valid", short: "JSON-LD", group: "structured", label: "JSON-LD 문법" },
  { id: "sd_breadcrumb", short: "Breadcrumb", group: "structured", label: "BreadcrumbList" },
];
const PAGE_CHECKS = CHECKS.filter((c) => !c.site);
const SEVERITY: Record<string, { label: string; cls: string; color: string }> = {
  critical: { label: "치명", cls: "red", color: "var(--c8)" },
  high: { label: "높음", cls: "red", color: "var(--c2)" },
  medium: { label: "보통", cls: "amber", color: "var(--c4)" },
  low: { label: "낮음", cls: "", color: OTHER },
};
const STATUS: Record<string, string> = { queued: "대기", running: "진단 중", done: "완료", failed: "실패" };
const SOURCE: Record<string, string> = { home: "홈", cited: "AI 인용", sitemap: "사이트맵" };

function Mark({ c }: { c?: Check }) {
  if (!c || c.score === null) return <span className="sub">–</span>;
  const s = c.score;
  return (
    <span title={c.detail} aria-label={s >= 0.999 ? "통과" : s > 0 ? "일부" : "실패"} className={`checkcell ${s >= 0.999 ? "ok" : s > 0 ? "part" : "no"}`}>
      {s >= 0.999 ? "✓" : s > 0 ? "△" : "✕"}
    </span>
  );
}

export default async function AuditPage({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const db = sql();
  const history = await db`
    select id, status, requested_by, created_at, finished_at, pages, readiness::float, technical::float, structured::float, error
    from audits where project_id = 1 order by id desc limit 20`;
  const wanted = Number(sp.id) || null;
  const latestDone = history.find((h) => h.status === "done");
  const a = (wanted ? history.find((h) => h.id === wanted) : null) ?? history.find((h) => h.status !== "failed") ?? history[0];
  const canRun = await allowed("runs.execute");
  const running = history.some((h) => h.status === "queued" || h.status === "running");
  const [own] = await db`select name, domains from brands where project_id = 1 and is_own limit 1`;

  const [detail] = a ? await db`select site, base_url from audits where id = ${a.id}` : [];
  const issues = a ? await db`select * from audit_issues where audit_id = ${a.id} order by id` : [];
  const pages = a
    ? await db`select * from audit_pages where audit_id = ${a.id}
               order by case source when 'home' then 0 when 'cited' then 1 else 2 end, cited desc, url`
    : [];
  const site = detail?.site ?? null;
  const prev = a ? history.find((h) => h.id < a.id && h.status === "done") : null;
  const marks = pages.flatMap((p) => PAGE_CHECKS.map((c) => p.checks?.[c.id]?.score)).filter((x): x is number => typeof x === "number");
  const past = history.filter((h) => h.status === "done").reverse(); // oldest first, for the trend
  const error = typeof sp.error === "string" ? sp.error : null;

  return (
    <>
      {running && <AutoRefresh />}
      <div className="page-head">
        <div>
          <h1>사이트 진단</h1>
          <div className="sub">
            {own?.name ?? "자사"} 사이트를 AI 크롤러 입장에서 점검합니다 ({(own?.domains ?? []).join(", ") || "도메인 없음"}).
            결과는 GEO 점수의 AI 준비도(20점)로 다음 수집부터 반영됩니다.
          </div>
        </div>
        <form action={startAudit}>
          <button className="btn primary" disabled={!canRun || running} title={!canRun ? "수집 실행 권한이 필요합니다" : undefined}>
            {running ? "진단 중…" : "지금 진단"}
          </button>
        </form>
      </div>
      {error && <div className="notice error" style={{ marginBottom: 16 }}>{error}</div>}
      {!canRun && <div className="sub" style={{ marginBottom: 12 }}>진단 실행은 슈퍼 어드민·수집 실행자만 할 수 있습니다.</div>}

      {!a ? (
        <div className="card stack">
          <b>아직 진단한 적이 없습니다.</b>
          <div className="sub">
            「지금 진단」을 누르면 자사 홈페이지, AI 답변이 인용한 자사 페이지, 사이트맵의 페이지를 최대 30개까지 열어
            robots.txt·AI 크롤러 접근·본문 노출·메타 태그·llms.txt·사이트맵·구조화 데이터를 확인합니다. 비용은 들지 않습니다.
            매주 월요일 아침에도 자동으로 진단합니다.
          </div>
        </div>
      ) : a.status !== "done" ? (
        <div className="card stack">
          <div className="row" style={{ gap: 8 }}>
            <b>진단 #{a.id}</b> <span className={`badge ${a.status === "failed" ? "red" : "blue"}`}>{STATUS[a.status]}</span>
          </div>
          {a.status === "failed" ? (
            <div className="notice error">{a.error ?? "알 수 없는 오류"}</div>
          ) : (
            <div className="sub">페이지를 여는 중입니다. 보통 1~3분 걸리며 화면이 자동으로 새로 고쳐집니다.</div>
          )}
          {latestDone && <Link href={`/audit?id=${latestDone.id}`}>마지막 완료 결과(#{latestDone.id}) 보기</Link>}
        </div>
      ) : (
        <div className="stack">
          <div className="grid g4">
            <div className="card">
              <h2 style={{ margin: 0 }}>AI 준비도</h2>
              <Gauge value={Number(a.readiness ?? 0)} label="AI 준비도">
                <div className="sub">
                  {prev ? <>직전 진단 #{prev.id} {num(prev.readiness, 1)} → {a.readiness - prev.readiness >= 0 ? "+" : ""}{num(a.readiness - prev.readiness, 1)}</> : "직전 진단 없음"}
                </div>
              </Gauge>
            </div>
            <Tile color="var(--c3)" label="기술 접근성 (준비도의 30%)" value={num(a.technical, 0)} ratio={(a.technical ?? 0) / 100}
                  trend={past.map((h) => Number(h.technical ?? 0))} delta="준비도 = (0.30 × 기술 접근성 + 0.15 × 구조화 데이터) ÷ 0.45" />
            <Tile color="var(--c7)" label="구조화 데이터 (15%)" value={num(a.structured, 0)} ratio={(a.structured ?? 0) / 100} trend={past.map((h) => Number(h.structured ?? 0))} />
            <div className="card kpi">
              <div className="label">아직 진단하지 않는 항목</div>
              <div className="sub" style={{ marginTop: 6, lineHeight: 1.7 }}>
                콘텐츠 적합성 25% · 신뢰 신호(YMYL) 30%<br />
                LLM 평가가 필요해 다음 단계에서 추가합니다. 그때까지 준비도는 위 두 영역만으로 계산합니다.
              </div>
            </div>
          </div>

          <div className="card">
            <div className="row between">
              <h2>개선 과제 ({issues.length})</h2>
              <span className="sub">심각도 → 준비도 영향 순 · 영향 = 고치면 오르는 준비도 점수</span>
            </div>
            {issues.length === 0 ? (
              <div className="sub">발견된 문제가 없습니다.</div>
            ) : (
              <>
              <div style={{ margin: "4px 0 12px" }}>
                <HBars labelWidth={260} textWidth={56} rows={[...issues].sort((x, y) => Number(y.impact) - Number(x.impact)).slice(0, 6).map((i) => ({
                  key: i.id, value: Number(i.impact), color: SEVERITY[i.severity].color, text: `+${num(i.impact, 1)}점`,
                  label: <><span className={`badge ${SEVERITY[i.severity].cls}`}>{SEVERITY[i.severity].label}</span> {i.title}</>, tip: i.recommendation ?? undefined,
                }))} />
                <div className="sub" style={{ marginTop: 6 }}>고치면 많이 오르는 순서입니다.</div>
              </div>
              <table>
                <thead>
                  <tr><th>심각도</th><th>문제</th><th className="num">페이지</th><th className="num">영향</th><th>권장 조치</th></tr>
                </thead>
                <tbody>
                  {issues.map((i) => (
                    <tr key={i.id}>
                      <td style={{ whiteSpace: "nowrap" }}><span className={`badge ${SEVERITY[i.severity].cls}`}>{SEVERITY[i.severity].label}</span></td>
                      <td>
                        <div><b>{i.title}</b></div>
                        <div className="sub">{i.detail}</div>
                        {(i.examples ?? []).length > 1 && (
                          <details>
                            <summary className="sub">해당 페이지</summary>
                            <ul className="sub" style={{ margin: "4px 0 0 16px" }}>
                              {i.examples.map((e: { url: string; detail: string }) => (
                                <li key={e.url}><a href={e.url} target="_blank" rel="noreferrer">{e.url}</a> — {e.detail}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
                      <td className="num">{i.pages || "사이트"}</td>
                      <td className="num">+{num(i.impact, 1)}</td>
                      <td className="sub" style={{ maxWidth: 380 }}>{i.recommendation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </>
            )}
          </div>

          <div className="grid g2">
            <div className="card">
              <h2>AI 크롤러별 상태</h2>
              <table>
                <thead><tr><th>크롤러</th><th>용도</th><th>robots.txt</th><th>실제 접속</th></tr></thead>
                <tbody>
                  {(site?.robots?.bots ?? []).map((b: { bot: string; kind: string; allowed: boolean }) => {
                    const t = (site?.ua_tests ?? []).find((u: { bot: string }) => u.bot === b.bot);
                    return (
                      <tr key={b.bot}>
                        <td>{b.bot}</td>
                        <td className="sub" style={{ whiteSpace: "nowrap" }}>{b.kind === "search" ? "검색·답변" : "학습"}</td>
                        <td><span className={`badge ${b.allowed ? "green" : b.kind === "search" ? "red" : "amber"}`}>{b.allowed ? "허용" : "차단"}</span></td>
                        <td>
                          {!t ? <span className="sub" style={{ whiteSpace: "nowrap" }}>토큰만 (접속 없음)</span> : (
                            <span className={`badge ${t.ok ? "green" : "red"}`} title={`HTTP ${t.status ?? "오류"} · 본문 ${t.text_chars}자 (일반 ${t.base_chars}자)`}>
                              {t.ok ? "정상" : `거부 (${t.status ?? "오류"})`}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="sub" style={{ marginTop: 8 }}>
                robots.txt: {site?.robots?.found ? "있음" : `없음 (HTTP ${site?.robots?.status ?? "–"}, 모두 허용으로 간주)`}
                {" · "}llms.txt: {site?.llms?.ok ? "정상" : site?.llms?.status === 200 ? "형식 미흡" : "없음"}{site?.llms?.note ? ` (${site.llms.note})` : ""}
                {" · "}사이트맵 URL {Number(site?.sitemap_urls ?? 0).toLocaleString()}개
              </div>
            </div>
            <div className="card">
              <h2>점검 항목별 점수</h2>
              <HBars max={1} labelWidth={210} textWidth={52} rows={CHECKS.map((c) => {
                const v = site?.checks?.[c.id]?.score as number | null | undefined;
                return {
                  key: c.id, label: c.label, value: v ?? 0, text: v == null ? "해당 없음" : `${num(v * 100, 0)} ${v >= 0.999 ? "✓" : v > 0 ? "△" : "✕"}`,
                  color: v != null && v >= 0.999 ? "var(--green)" : v != null && v >= 0.5 ? "#e0a100" : "var(--red)", tip: site?.checks?.[c.id]?.detail || undefined,
                };
              })} />
              <div className="sub" style={{ marginTop: 8 }}>페이지 점수는 중요도 가중 평균입니다 (홈 3 · AI가 인용한 페이지 2 · 사이트맵 1).</div>
            </div>
          </div>

          <div className="card">
            <h2>진단한 페이지 ({pages.length})</h2>
            <div style={{ maxWidth: 520, margin: "0 0 12px" }}>
              <Split parts={[
                { key: "ok", name: "통과", value: marks.filter((x) => x >= 0.999).length, color: "var(--green)" },
                { key: "part", name: "일부", value: marks.filter((x) => x > 0 && x < 0.999).length, color: "#b26a00" },
                { key: "no", name: "실패", value: marks.filter((x) => x <= 0).length, color: "var(--red)" },
              ]} />
              <div className="sub" style={{ marginTop: 4 }}>
                페이지 점검 {marks.length}건: 통과 {marks.filter((x) => x >= 0.999).length} · 일부 {marks.filter((x) => x > 0 && x < 0.999).length} · 실패 {marks.filter((x) => x <= 0).length}
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>페이지</th><th>출처</th><th className="num">본문</th>
                    {PAGE_CHECKS.map((c) => <th key={c.id} style={{ fontSize: 12, whiteSpace: "nowrap" }} title={c.label}>{c.short ?? c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {pages.map((p) => (
                    <tr key={p.url}>
                      <td style={{ maxWidth: 320 }}>
                        <a href={p.url} target="_blank" rel="noreferrer" style={{ wordBreak: "break-all" }}>{p.url.replace(/^https?:\/\//, "")}</a>
                        <div className="sub">
                          {p.status ? `HTTP ${p.status}` : p.error}
                          {p.title ? ` · ${p.title}` : ""}
                          {p.schema_types?.length ? ` · ${p.schema_types.join(", ")}` : ""}
                        </div>
                      </td>
                      <td className="sub" style={{ whiteSpace: "nowrap" }}>{SOURCE[p.source] ?? p.source}{p.cited ? ` ${p.cited}회` : ""}</td>
                      <td className="num">{p.text_chars != null ? Number(p.text_chars).toLocaleString() : "–"}</td>
                      {PAGE_CHECKS.map((c) => <td key={c.id}><Mark c={p.checks?.[c.id]} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="sub" style={{ marginTop: 8 }}>✓ 통과 · △ 일부 · ✕ 실패. 칸에 마우스를 올리면 상세 내용이 보입니다.</div>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>진단 이력</h2>
          {past.length > 1 && (
            <LineChart title="AI 준비도 추이" max={100} height={180} labels={past.map((h) => `#${h.id}`)} notes={past.map((h) => `진단 #${h.id} · ${dt(h.finished_at)}`)}
                       series={[{ name: "AI 준비도", color: AREA.readiness, strong: true, values: past.map((h) => (h.readiness === null ? null : Number(h.readiness))) }]} />
          )}
          <table>
            <thead>
              <tr><th>#</th><th>상태</th><th>요청</th><th>완료</th><th className="num">페이지</th><th className="num">준비도</th><th className="num">기술</th><th className="num">구조화</th></tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className={a && h.id === a.id ? "active" : undefined}>
                  <td><Link href={`/audit?id=${h.id}`}>#{h.id}</Link></td>
                  <td>
                    <span className={`badge ${h.status === "done" ? "green" : h.status === "failed" ? "red" : "blue"}`}>{STATUS[h.status]}</span>
                    {h.id === latestDone?.id && <span className="sub"> · 점수 반영</span>}
                  </td>
                  <td className="sub">{h.requested_by} · {dt(h.created_at)}</td>
                  <td className="sub">{h.finished_at ? dt(h.finished_at) : "–"}</td>
                  <td className="num">{h.pages ?? "–"}</td>
                  <td className="num">{num(h.readiness, 1)}</td>
                  <td className="num">{num(h.technical, 1)}</td>
                  <td className="num">{num(h.structured, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
