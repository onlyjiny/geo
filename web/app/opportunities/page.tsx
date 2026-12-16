import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { pct } from "@/lib/format";
import { describe, filterOptions, ids, opportunities, type Opportunity, parseFilters, PERIODS, runWindow } from "@/lib/metrics";

type SP = Promise<Record<string, string | string[] | undefined>>;

function Table({ list, kind }: { list: Opportunity[]; kind: "comp" | "uncited" }) {
  if (list.length === 0) return <p className="muted">해당하는 프롬프트가 없습니다.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>프롬프트</th><th>상품</th><th className="num">중요도</th>
          {kind === "comp" ? (
            <><th className="num">경쟁사 등장</th><th>언급된 경쟁사</th><th>경쟁사만 나온 엔진</th></>
          ) : (
            <><th className="num">자사 언급</th><th className="num">경쟁사 등장</th><th>함께 언급된 경쟁사</th></>
          )}
        </tr>
      </thead>
      <tbody>
        {list.map((o) => (
          <tr key={o.id}>
            <td><Link href={`/prompts/${o.id}`}>{o.text}</Link></td>
            <td>{o.product}</td>
            <td className="num">{o.importance.toFixed(1)}</td>
            {kind === "comp" ? (
              <>
                <td className="num">{o.comp}/{o.n} ({pct(o.comp / o.n)})</td>
                <td>{o.competitors.slice(0, 4).join(", ")}</td>
                <td className="sub">{o.engines.join(", ")}</td>
              </>
            ) : (
              <>
                <td className="num">{o.own}/{o.n} ({pct(o.own / o.n)})</td>
                <td className="num">{o.comp}/{o.n}</td>
                <td>{o.competitors.slice(0, 4).join(", ")}</td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function Opportunities({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const opts = await filterOptions();
  const win = await runWindow(f);
  const opp = await opportunities(ids(win.current), f);
  const scope = describe(f, opts.engines);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="sub"><Link href="/">대시보드</Link> / 기회 프롬프트</div>
          <h1>기회 프롬프트</h1>
          <div className="sub">{win.current.length ? win.label : "선택한 기간에 공식 수집 결과가 없습니다."}{scope && ` · ${scope}`}</div>
        </div>
      </div>
      <FilterBar value={f} periods={PERIODS} engines={opts.engines} products={opts.products} />
      <div className="stack">
        <div className="card">
          <h2>경쟁사만 언급되는 프롬프트 ({opp.competitorOnly.length})</h2>
          <div className="sub" style={{ marginBottom: 8 }}>
            경쟁사는 답변에 나오는데 자사는 한 번도 나오지 않은 질문입니다. 중요도 × 경쟁사 등장률 순으로 정렬합니다.
            콘텐츠 보강이나 외부 출처 확보가 가장 먼저 필요한 질문입니다.
          </div>
          <Table list={opp.competitorOnly} kind="comp" />
        </div>
        <div className="card">
          <h2>언급되지만 인용되지 않는 프롬프트 ({opp.uncited.length})</h2>
          <div className="sub" style={{ marginBottom: 8 }}>
            답변에 자사가 나오지만 자사 도메인 페이지는 출처로 한 번도 인용되지 않은 질문입니다.
            이 질문에 답하는 자사 페이지가 없거나, AI가 읽기 어려운 형태일 수 있습니다.
          </div>
          <Table list={opp.uncited} kind="uncited" />
        </div>
      </div>
    </>
  );
}
