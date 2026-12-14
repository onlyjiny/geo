import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { RunPanel } from "@/components/RunPanel";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";

const RISK: Record<string, [string, string]> = { risk: ["위험", "red"], caution: ["주의", "amber"] };

export default async function PromptDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const id = Number((await params).id);
  const { msg } = await searchParams;
  const [prompt] = await sql()`select * from prompts where id = ${id}`;
  if (!prompt) notFound();
  const [run] = await sql()`
    select r.* from runs r where exists (select 1 from responses x where x.run_id = r.id and x.prompt_id = ${id})
    order by r.id desc limit 1`;
  const rows = run
    ? await sql()`
        select r.id, r.engine_code, e.label, e.channel, r.sample_no, r.status, r.answer_text, r.citations, r.error,
               a.own_mentioned, a.own_position, a.own_cited, a.sentiment, a.risk_level, a.risk_codes,
               a.risk_evidence, a.brands, a.analyzer, coalesce(a.products, '{}') as products, r.model,
               r.raw->'searched' as searched, coalesce(r.raw->'queries', '[]') as queries
        from responses r join engines e on e.code = r.engine_code
        left join analyses a on a.response_id = r.id
        where r.run_id = ${run.id} and r.prompt_id = ${id}
        order by e.sort_order, r.sample_no`
    : [];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="sub"><Link href="/prompts">프롬프트</Link> / 상세</div>
          <h1>{prompt.text}</h1>
          <div className="sub">
            {prompt.product_group} · {prompt.intent} · 중요도 {Number(prompt.importance).toFixed(1)}
            {` · ${prompt.set_type === "core" ? "핵심 세트" : "탐색 세트"}`}
            {run && ` · 수집 #${run.id} (${run.official ? "공식" : "참고"}) ${dt(run.finished_at ?? run.created_at)}`}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            {prompt.deleted_at && <span className="badge red">삭제됨</span>}
            {!prompt.deleted_at && !prompt.active && <span className="badge">수집 제외</span>}
          </div>
        </div>
        {!prompt.deleted_at && <Link className="btn" href={`/prompts/${id}/edit`}>수정</Link>}
      </div>
      <div className="stack">
        {msg && <div className="notice">{msg}</div>}
        {prompt.deleted_at
          ? <div className="notice">삭제된 프롬프트입니다. 프롬프트 → 삭제됨 목록에서 복원할 수 있습니다.</div>
          : <RunPanel promptIds={[id]} />}
        {rows.length === 0 && <div className="card">아직 수집된 응답이 없습니다.</div>}
        {rows.map((r) => (
          <div className="card stack" key={r.id}>
            <div className="row between">
              <div className="row">
                <b>{r.label}</b>
                <span className="badge">{r.channel === "api" ? "API" : "화면"}</span>
                <span className="sub">샘플 {r.sample_no}{r.model && ` · ${r.model}`}</span>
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
                <details>
                  <summary>응답 원문 보기</summary>
                  <div className="answer">{r.answer_text || "(AI 답변이 표시되지 않은 검색 결과)"}</div>
                </details>
                {r.citations.length > 0 && (
                  <div className="sub">
                    인용 {r.citations.length}건:{" "}
                    {r.citations.map((c: { url: string; domain: string }, i: number) => (
                      <span key={i}>
                        {i ? ", " : ""}
                        <a href={c.url} target="_blank" rel="noreferrer">{c.domain || c.url}</a>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
