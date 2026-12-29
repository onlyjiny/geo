import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { CellBar, HBars, Legend, Split, TableView, Tile } from "@/components/Charts";
import { OTHER, OWN } from "@/lib/chart";
import { pct } from "@/lib/format";
import { describe, filterOptions, ids, parseFilters, PERIODS, runWindow } from "@/lib/metrics";
import { SOURCE_TYPES, sourceMix, sourceStats, type SourceType } from "@/lib/sources";

type SP = Promise<Record<string, string | string[] | undefined>>;

// Groups for the per-engine mix; nine types would be too many colors in one bar.
const MIX: { name: string; types: SourceType[]; color: string }[] = [
  { name: "자사", types: ["자사"], color: OWN },
  { name: "경쟁사", types: ["경쟁사"], color: "var(--c2)" },
  { name: "언론", types: ["언론"], color: "var(--c3)" },
  { name: "커뮤니티·블로그", types: ["커뮤니티·블로그"], color: "var(--c4)" },
  { name: "금융 포털·비교", types: ["금융 포털·비교"], color: "var(--c5)" },
  { name: "그 밖", types: ["위키", "영상", "공공·협회", "기타"], color: OTHER },
];
const TONE: Record<string, string> = { 자사: "green", 경쟁사: "red", 언론: "blue", 공공·협회: "amber" };

export default async function Sources({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const type = typeof sp.type === "string" ? sp.type : "";
  const opts = await filterOptions();
  const win = await runWindow(f);
  const st = await sourceStats(ids(win.current), f);
  const mix = await sourceMix(ids(win.current), f, st.brands);
  const scope = describe(f, opts.engines);
  const engineLabel = new Map(opts.engines.map((e) => [e.code, e.label]));

  const byType = SOURCE_TYPES.map((t) => {
    const ds = st.domains.filter((d) => d.type === t);
    return { type: t, domains: ds.length, citations: ds.reduce((a, d) => a + d.citations, 0) };
  }).filter((t) => t.citations > 0);
  const maxType = Math.max(1, ...byType.map((t) => t.citations));
  const ranked = (type ? st.domains.filter((d) => d.type === type) : st.domains).slice(0, 50);
  const maxAnswers = Math.max(1, ...ranked.map((d) => d.answers));
  const ownCited = st.domains.filter((d) => d.type === "자사").reduce((a, d) => a + d.answers, 0);
  // FR-SRC-04: third-party sources used in answers that name competitors but not us.
  const gap = st.domains
    .filter((d) => d.type !== "자사" && d.type !== "경쟁사" && d.comp_only >= 2 && d.comp_only > d.with_own)
    .sort((a, b) => b.comp_only - a.comp_only)
    .slice(0, 20);
  const typeHref = (t: string) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "type" && typeof v === "string") as [string, string][]);
    if (t) q.set("type", t);
    return q.size ? `/sources?${q}` : "/sources";
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>인용 소스</h1>
          <div className="sub">{win.current.length ? win.label : "선택한 기간에 공식 수집 결과가 없습니다."}{scope && ` · ${scope}`}</div>
        </div>
      </div>
      <FilterBar value={f} periods={PERIODS} engines={opts.engines} products={opts.products} />

      {st.totalAnswers === 0 ? (
        <div className="card">선택한 조건에 맞는 응답이 없습니다.</div>
      ) : (
        <div className="stack">
          <div className="grid g4">
            <Tile label="출처가 있는 답변" value={pct(st.citedAnswers / st.totalAnswers)} ratio={st.citedAnswers / st.totalAnswers}
                  delta={`${st.citedAnswers} / ${st.totalAnswers}건`} />
            <Tile label="자사 도메인 인용 답변" value={pct(ownCited / st.totalAnswers)} ratio={ownCited / st.totalAnswers}
                  delta={`${ownCited}건 · 자사 페이지 ${st.ownPages.length}개`} />
            <Tile label="인용 링크" value={st.totalCitations.toLocaleString()} delta={`도메인 ${st.domains.length}개`} />
            <Tile label="외부 권위 갭" value={gap.length} delta="경쟁사 쪽 답변에만 쓰이는 출처" />
          </div>

          <div className="grid g2">
            <div className="card">
              <h2>소스 유형 분포</h2>
              <HBars max={maxType} labelWidth={120} textWidth={48} rows={byType.map((t) => ({
                key: t.type, label: <Link href={typeHref(t.type)}>{t.type}</Link>, value: t.citations, own: t.type === "자사",
                text: pct(t.citations / st.totalCitations, 1), tip: `링크 ${t.citations.toLocaleString()}개 · 도메인 ${t.domains}개`,
              }))} />
              <div className="sub" style={{ marginTop: 8 }}>
                유형은 브랜드 도메인(설정 › 브랜드 엔터티·경쟁사)과 내장 도메인 목록으로 자동 분류합니다. 목록에 없는 도메인은 기타입니다.
              </div>
            </div>
            <div className="card">
              <h2>외부 권위 갭</h2>
              <div className="sub" style={{ marginBottom: 8 }}>
                경쟁사만 언급된 답변에서 인용된 제3자 출처입니다. 이 매체·사이트에 자사 정보가 실리면 답변에 함께 나올 가능성이 커집니다.
              </div>
              {gap.length === 0 ? (
                <p className="muted">해당하는 출처가 없습니다.</p>
              ) : (
                <>
                  <Legend items={[{ name: "경쟁사만 언급된 답변", color: "var(--c2)" }, { name: "자사도 언급된 답변", color: OWN }]} />
                  <div className="hbars" style={{ marginTop: 10 }}>
                    {gap.slice(0, 10).map((d) => (
                      <div key={d.domain} className="hbar" style={{ gridTemplateColumns: "150px minmax(0, 1fr)" }}>
                        <div className="hbar-label">{d.domain}</div>
                        <div style={{ width: `${((d.comp_only + d.with_own) / Math.max(...gap.map((g) => g.comp_only + g.with_own))) * 100}%`, minWidth: 80 }}>
                          <Split parts={[
                            { key: "c", name: "경쟁사만 언급된 답변", value: d.comp_only, color: "var(--c2)" },
                            { key: "o", name: "자사도 언급된 답변", value: d.with_own, color: OWN },
                          ]} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <TableView><table>
                  <thead><tr><th>도메인</th><th>유형</th><th className="num">경쟁사만</th><th className="num">자사 포함</th></tr></thead>
                  <tbody>
                    {gap.map((d) => (
                      <tr key={d.domain}>
                        <td>{d.domain}</td>
                        <td><span className={`badge ${TONE[d.type] ?? ""}`}>{d.type}</span></td>
                        <td className="num">{d.comp_only}</td>
                        <td className="num">{d.with_own}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></TableView>
                </>
              )}
            </div>
          </div>

          <div className="card">
            <h2>엔진별 출처 구성</h2>
            <div className="sub" style={{ marginBottom: 8 }}>엔진마다 어떤 종류의 사이트를 근거로 쓰는지 보여 줍니다 (인용 링크 기준)</div>
            <Legend items={MIX} />
            <div className="hbars" style={{ marginTop: 12 }}>
              {opts.engines.filter((e) => mix.has(e.code)).map((e) => (
                <div key={e.code} className="hbar" style={{ gridTemplateColumns: "180px minmax(0, 1fr)" }}>
                  <div className="hbar-label">{e.label}</div>
                  <Split parts={MIX.map((g) => ({ key: g.name, name: g.name, color: g.color, value: g.types.reduce((a, t) => a + (mix.get(e.code)!.get(t) ?? 0), 0) }))} />
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="row between">
              <h2>인용 도메인 순위{type && ` — ${type}`}</h2>
              <div className="chips">
                <Link className={`badge ${type ? "" : "blue"}`} href={typeHref("")}>전체</Link>
                {byType.map((t) => (
                  <Link key={t.type} className={`badge ${type === t.type ? "blue" : ""}`} href={typeHref(t.type)}>{t.type}</Link>
                ))}
              </div>
            </div>
            <div style={{ overflowX: "auto" }}><table>
              <thead>
                <tr>
                  <th style={{ width: 30 }}>#</th><th>도메인</th><th>유형</th><th>인용된 답변 비율</th>
                  <th className="num">답변</th><th className="num">링크</th><th className="num">프롬프트</th><th className="num">엔진</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((d, i) => (
                  <tr key={d.domain}>
                    <td className="sub">{i + 1}</td>
                    <td>{d.type === "자사" ? <b>{d.domain}</b> : d.domain}</td>
                    <td><span className={`badge ${TONE[d.type] ?? ""}`}>{d.brand ? `${d.type} · ${d.brand}` : d.type}</span></td>
                    <td style={{ width: "28%" }}><CellBar value={d.answers / maxAnswers} own={d.type === "자사"} text={pct(d.answers / st.totalAnswers, 1)} /></td>
                    <td className="num">{d.answers}</td>
                    <td className="num">{d.citations}</td>
                    <td className="num">{d.prompts}</td>
                    <td className="num">{d.engines}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {ranked.length === 50 && <div className="sub" style={{ marginTop: 8 }}>상위 50개만 표시합니다.</div>}
          </div>

          <div className="card">
            <h2>자사 페이지별 인용</h2>
            <div className="sub" style={{ marginBottom: 8 }}>
              자사 도메인 중 실제로 출처로 쓰인 페이지입니다. 한 번도 인용되지 않은 핵심 페이지는 사이트 진단(페이지 목록 수집)을 추가하면 함께 보여 줍니다.
            </div>
            {st.ownPages.length === 0 ? (
              <p className="muted">자사 페이지 인용이 없습니다. 설정 › 브랜드 엔터티의 도메인이 맞는지 확인하세요.</p>
            ) : (
              <table>
                <thead><tr><th>페이지</th><th className="num">인용</th><th className="num">프롬프트</th><th>엔진</th><th>예시 프롬프트</th></tr></thead>
                <tbody>
                  {st.ownPages.map((p) => (
                    <tr key={p.page}>
                      <td style={{ maxWidth: 360, wordBreak: "break-all" }}>
                        <a href={p.page} target="_blank" rel="noreferrer">{p.title || p.page}</a>
                        {p.title && <div className="sub">{p.page}</div>}
                      </td>
                      <td className="num">{p.citations}</td>
                      <td className="num">{p.prompts}</td>
                      <td className="sub">{p.engines.map((e) => engineLabel.get(e) ?? e).join(", ")}</td>
                      <td className="sub">{p.prompt_ids.map((id, i) => <span key={id}>{i ? " " : ""}<Link href={`/prompts/${id}`}>#{id}</Link></span>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </>
  );
}
