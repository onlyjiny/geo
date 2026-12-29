import { Legend } from "@/components/Charts";
import { LineChart } from "@/components/LineChart";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Highlight, HighlightLegend } from "@/components/Highlight";
import { RunPanel } from "@/components/RunPanel";
import { allowed } from "@/lib/auth";
import { sql } from "@/lib/db";
import { providerOf } from "@/lib/engines";
import { dt, num } from "@/lib/format";
import type { BrandTerms } from "@/lib/matching";

const RISK: Record<string, [string, string]> = { risk: ["위험", "red"], caution: ["주의", "amber"] };
const MATRIX_RUNS = 8;

type Cite = { url: string; domain?: string; title?: string };
const host = (c: Cite) => (c.domain || c.url.replace(/^[a-z]+:\/\//i, "").split("/")[0]).toLowerCase().replace(/^www\./, "");

export default async function PromptDetail({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; run?: string; engine?: string }>;
}) {
  await connection();
  const id = Number((await params).id);
  const sp = await searchParams;
  const [prompt] = await sql()`select * from prompts where id = ${id}`;
  if (!prompt) notFound();

  // Recent runs that include this prompt (columns of the engine x run matrix).
  const runs = await sql()`
    select r.id, r.official, r.finished_at, r.created_at from runs r
    where exists (select 1 from responses x where x.run_id = r.id and x.prompt_id = ${id})
    order by r.id desc limit ${MATRIX_RUNS}`;
  const run = runs.find((r) => r.id === Number(sp.run)) ?? runs[0];
  const cells = runs.length
    ? await sql()`
        select r.run_id, r.engine_code, e.label, e.channel, e.sort_order,
               count(*) filter (where r.status = 'ok')::int as ok,
               count(*) filter (where r.status = 'error')::int as failed,
               count(*) filter (where a.own_mentioned)::int as own,
               count(*) filter (where a.own_cited)::int as cited,
               avg(a.own_position)::float as pos
        from responses r join engines e on e.code = r.engine_code
        left join analyses a on a.response_id = r.id
        where r.prompt_id = ${id} and r.run_id = any(${runs.map((r) => r.id)})
        group by r.run_id, r.engine_code, e.label, e.channel, e.sort_order`
    : [];
  const matrixEngines = [...new Map(cells.map((c) => [c.engine_code, c])).values()].sort((a, b) => a.sort_order - b.sort_order);
  const cell = new Map(cells.map((c) => [`${c.engine_code}|${c.run_id}`, c]));
  const cols = [...runs].reverse();
  const rates = cols.map((r) => {
    const cs = cells.filter((c) => c.run_id === r.id);
    const sum = (k: "ok" | "own" | "cited") => cs.reduce((a, c) => a + Number(c[k]), 0);
    return { id: r.id as number, ok: sum("ok"), own: sum("own"), cited: sum("cited") };
  }).filter((r) => r.ok > 0);

  const all = run
    ? await sql()`
        select r.id, r.engine_code, e.label, e.channel, r.sample_no, r.status, r.answer_text, r.citations, r.error,
               a.own_mentioned, a.own_position, a.own_cited, a.sentiment::float as sentiment, a.risk_level, a.risk_codes,
               a.risk_evidence, a.brands, a.analyzer, coalesce(a.products, '{}') as products, r.model,
               r.raw->'searched' as searched, coalesce(r.raw->'queries', '[]') as queries, r.raw->>'cited_from' as cited_from, r.raw->>'provider' as provider
        from responses r join engines e on e.code = r.engine_code
        left join analyses a on a.response_id = r.id
        where r.run_id = ${run.id} and r.prompt_id = ${id}
        order by e.sort_order, r.sample_no`
    : [];
  const tabs = [...new Map(all.map((r) => [r.engine_code, { code: r.engine_code as string, label: r.label as string, channel: r.channel as string }])).values()];
  const engine = tabs.some((t) => t.code === sp.engine) ? sp.engine! : "";
  const rows = engine ? all.filter((r) => r.engine_code === engine) : all;
  const brands = (await sql()`
    select id, name, name_en, aliases, variants, products, domains, is_own, tracked
    from brands where project_id = ${prompt.project_id}`) as unknown as BrandTerms[];
  const norm = (d: string) => d.toLowerCase().replace(/^www\./, "");
  const domainOf = (d: string) => brands.find((b) => b.domains.some((x) => x && (d === norm(x) || d.endsWith("." + norm(x)))));

  const href = (q: { run?: number; engine?: string }) => {
    const p = new URLSearchParams();
    const r = q.run ?? run?.id;
    if (r && r !== runs[0]?.id) p.set("run", String(r));
    const e = q.engine ?? engine;
    if (e) p.set("engine", e);
    return p.size ? `/prompts/${id}?${p}` : `/prompts/${id}`;
  };
  const heat = (c: { ok?: unknown; own?: unknown }) => {
    const ok = Number(c.ok), own = Number(c.own);
    const r = own / ok;
    return r === 0 ? "heat0" : r < 0.5 ? "heat1" : r < 1 ? "heat2" : "heat3";
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="sub"><Link href="/prompts">프롬프트</Link> / 상세</div>
          <h1>{prompt.text}</h1>
          <div className="sub">
            {prompt.product_group} · {prompt.intent} · 중요도 {Number(prompt.importance).toFixed(1)}
            {` · ${prompt.set_type === "core" ? "핵심 세트" : "탐색 세트"}`}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            {prompt.deleted_at && <span className="badge red">삭제됨</span>}
            {!prompt.deleted_at && !prompt.active && <span className="badge">수집 제외</span>}
          </div>
        </div>
        {!prompt.deleted_at && (await allowed("prompts.edit")) && <Link className="btn" href={`/prompts/${id}/edit`}>수정</Link>}
      </div>
      <div className="stack">
        {sp.msg && <div className="notice">{sp.msg}</div>}
        {prompt.deleted_at
          ? <div className="notice">삭제된 프롬프트입니다. 프롬프트 → 삭제됨 목록에서 복원할 수 있습니다.</div>
          : <RunPanel promptIds={[id]} canRun={await allowed("runs.execute")} />}

        {runs.length === 0 ? (
          <div className="card">아직 수집된 응답이 없습니다.</div>
        ) : (
          <>
            {rates.length > 1 && (
              <div className="card">
                <h2>자사 언급·인용 추이</h2>
                <Legend items={[{ name: "자사 언급률", color: "var(--c1)", line: true }, { name: "자사 인용률", color: "var(--c3)", line: true }]} />
                <LineChart title="회차별 자사 언급률과 인용률" fmt="pct" max={1} height={190} labels={rates.map((r) => `#${r.id}`)}
                           notes={rates.map((r) => `수집 #${r.id} · 성공한 답변 ${r.ok}건`)}
                           series={[
                             { name: "자사 언급률", color: "var(--c1)", strong: true, values: rates.map((r) => r.own / r.ok) },
                             { name: "자사 인용률", color: "var(--c3)", values: rates.map((r) => r.cited / r.ok) },
                           ]} />
              </div>
            )}

            <div className="card">
              <h2>엔진 × 수집 회차</h2>
              <div className="sub" style={{ marginBottom: 8 }}>
                칸마다 자사 언급 샘플 수 / 성공 샘플 수와 평균 언급 순위입니다. 칸을 누르면 그 회차·엔진의 답변을 봅니다. (최근 {MATRIX_RUNS}회)
              </div>
              <div className="scroll-x">
                <table className="matrix">
                  <thead>
                    <tr>
                      <th>엔진</th>
                      {cols.map((r) => (
                        <th key={r.id} style={{ textAlign: "center" }}>
                          <Link href={href({ run: r.id, engine: "" })}>#{r.id}</Link>
                          <div className="sub" style={{ fontWeight: 400 }}>
                            {r.official ? "공식" : "참고"} · {new Date(r.finished_at ?? r.created_at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" })}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrixEngines.map((e) => (
                      <tr key={e.engine_code}>
                        <td style={{ whiteSpace: "nowrap" }}>{e.label} <span className="badge">{e.channel === "api" ? "API" : "화면"}</span></td>
                        {cols.map((r) => {
                          const c = cell.get(`${e.engine_code}|${r.id}`);
                          const sel = r.id === run.id && e.engine_code === engine;
                          return (
                            <td key={r.id} className="cell">
                              {!c ? <span className="sub">–</span> : c.ok === 0 ? (
                                <Link href={href({ run: r.id, engine: e.engine_code })} className={`heat0${sel ? " sel" : ""}`}>실패 {c.failed}</Link>
                              ) : (
                                <Link href={href({ run: r.id, engine: e.engine_code })} className={`${heat(c)}${sel ? " sel" : ""}`}
                                      title={`자사 인용 ${c.cited}건${c.failed ? ` · 실패 ${c.failed}건` : ""}`}>
                                  {c.own}/{c.ok}{c.pos ? ` · ${num(c.pos)}위` : ""}{c.cited > 0 ? " 🔗" : ""}
                                </Link>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="legend" style={{ marginTop: 8 }}>
                <span className="badge heat0">미언급</span><span className="badge heat1">절반 미만</span>
                <span className="badge heat2">절반 이상</span><span className="badge heat3">모든 샘플</span>
                <span>🔗 자사 도메인 인용 있음</span>
              </div>
            </div>

            <div className="card">
              <div className="row between">
                <h2 style={{ margin: 0 }}>
                  수집 #{run.id} 답변 <span className="sub" style={{ fontWeight: 400 }}>({run.official ? "공식" : "참고"} · {dt(run.finished_at ?? run.created_at)})</span>
                </h2>
                <HighlightLegend />
              </div>
              <nav className="tabs" style={{ marginTop: 10 }}>
                <Link href={href({ engine: "" })} className={engine ? undefined : "active"}>전체 ({all.length})</Link>
                {tabs.map((t) => (
                  <Link key={t.code} href={href({ engine: t.code })} className={engine === t.code ? "active" : undefined}>
                    {t.label} <span className="badge">{t.channel === "api" ? "API" : "화면"}</span>
                  </Link>
                ))}
              </nav>
            </div>

            {engine && rows.length > 1 && (
              <div className="card">
                <h2>샘플 비교</h2>
                <div className="sub" style={{ marginBottom: 8 }}>같은 질문을 {rows.length}번 물었을 때의 차이입니다.</div>
                <table>
                  <thead>
                    <tr><th>샘플</th><th>자사</th><th className="num">순위</th><th>언급 순서</th><th className="num">인용</th><th className="num">감성</th><th>위험</th><th className="num">길이</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td><a href={`#r${r.id}`}>샘플 {r.sample_no}</a></td>
                        {r.status === "error" ? (
                          <td colSpan={7}><span className="badge red">수집 실패</span></td>
                        ) : (
                          <>
                            <td>{r.own_mentioned ? <span className="badge green">언급</span> : <span className="badge red">미언급</span>}</td>
                            <td className="num">{r.own_position ?? "–"}</td>
                            <td className="sub">{r.brands.map((b: { name: string }) => b.name).join(" → ") || "없음"}</td>
                            <td className="num">{r.citations.length}{r.own_cited && " (자사)"}</td>
                            <td className="num">{num(r.sentiment, 2)}</td>
                            <td>{RISK[r.risk_level] ? <span className={`badge ${RISK[r.risk_level][1]}`}>{RISK[r.risk_level][0]}</span> : "–"}</td>
                            <td className="num">{(r.answer_text ?? "").length.toLocaleString()}자</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {rows.map((r) => (
              <div className="card stack" key={r.id} id={`r${r.id}`}>
                <div className="row between">
                  <div className="row">
                    <b>{r.label}</b>
                    <span className="badge">{r.channel === "api" ? "API" : "화면"}</span>
                    <span className="sub">샘플 {r.sample_no}{r.model && ` · ${r.model}`}{r.provider && ` · ${providerOf(r.provider)?.name ?? r.provider}`}</span>
                  </div>
                  <div className="row">
                    {r.status === "error" ? (
                      <span className="badge red">수집 실패</span>
                    ) : (
                      <>
                        <span className={`badge ${r.own_mentioned ? "green" : "red"}`}>
                          {r.own_mentioned ? `자사 언급 ${r.own_position}위` : "자사 미언급"}
                        </span>
                        {r.own_cited && <span className="badge blue">자사 도메인 인용</span>}
                        {r.products.length > 0 && <span className="badge amber" title="답변에 함께 나온 자사 상품">상품: {r.products.join(", ")}</span>}
                        {RISK[r.risk_level] && (
                          <span className={`badge ${RISK[r.risk_level][1]}`}>
                            {RISK[r.risk_level][0]} {r.risk_codes.join(",")}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {r.status === "error" ? (
                  <div className="error">{r.error}</div>
                ) : (
                  <>
                    <div className="sub">
                      언급 순서: {r.brands.length ? r.brands.map((b: { name: string }) => b.name).join(" → ") : "없음"}
                      {" · "}분석: {r.analyzer === "rule" ? "규칙" : r.analyzer}
                      {r.channel === "api" && r.searched !== null && (
                        <>
                          {" · "}웹 검색:{" "}
                          {!r.searched
                            ? "안 함 (학습 데이터로만 답변)"
                            : r.queries.length
                              ? r.queries.map((q: string) => `“${q}”`).join(", ")
                              : "함"}
                        </>
                      )}
                    </div>
                    {r.risk_evidence && <div className="notice">근거 문장: {r.risk_evidence}</div>}
                    <details open={Boolean(engine)}>
                      <summary>응답 원문</summary>
                      <div className="answer">
                        {r.answer_text
                          ? <Highlight text={r.answer_text} brands={brands} evidence={r.risk_evidence} />
                          : "(AI 답변이 표시되지 않은 검색 결과)"}
                      </div>
                    </details>
                    {r.citations.length === 0 && r.channel === "api" && r.searched === true && (
                      <div className="sub muted">인용 없음: 웹 검색은 했지만 답변에 인용 표시가 없습니다. 12/16 이전 수집분은 검색 결과 링크도 저장하지 않았습니다.</div>
                    )}
                    {r.citations.length > 0 && (
                      <div className="sub">
                        {r.cited_from === "search_results" ? "검색 결과 출처" : "인용"} {r.citations.length}건
                        {r.cited_from === "search_results" && <span className="muted"> (답변에 인용 표시가 없어 검색한 페이지로 대신함)</span>}:{" "}
                        {r.citations.map((c: Cite, i: number) => {
                          const b = domainOf(host(c));
                          return (
                            <span key={i}>
                              {i ? ", " : ""}
                              <span className="muted">[{i + 1}]</span>{" "}
                              <a href={c.url} target="_blank" rel="noreferrer" title={c.title ?? c.url}>
                                {b ? <mark className={b.is_own ? "own" : "comp"}>{host(c)}</mark> : host(c)}
                              </a>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
