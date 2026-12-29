import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { CellBar, HBars, Tile } from "@/components/Charts";
import { brandPalette } from "@/lib/competition";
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
            <><th>경쟁사 등장률</th><th>언급된 경쟁사</th><th>경쟁사만 나온 엔진</th></>
          ) : (
            <><th>자사 언급률</th><th>경쟁사 등장률</th><th>함께 언급된 경쟁사</th></>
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
                <td style={{ minWidth: 150 }}><CellBar color="var(--c2)" value={o.comp / o.n} text={pct(o.comp / o.n)} tip={`답변 ${o.n}건 중 ${o.comp}건`} /></td>
                <td>{o.competitors.slice(0, 4).join(", ")}</td>
                <td className="sub">{o.engines.join(", ")}</td>
              </>
            ) : (
              <>
                <td style={{ minWidth: 150 }}><CellBar value={o.own / o.n} text={pct(o.own / o.n)} tip={`답변 ${o.n}건 중 ${o.own}건`} /></td>
                <td style={{ minWidth: 150 }}><CellBar color="var(--c2)" value={o.comp / o.n} text={pct(o.comp / o.n)} tip={`답변 ${o.n}건 중 ${o.comp}건`} /></td>
                <td>{o.competitors.slice(0, 4).join(", ")}</td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** How many prompts each key (product, competitor, engine) accounts for, most first. */
function tally(keys: string[]) {
  const n = new Map<string, number>();
  for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 8);
}

function Counts({ title, help, list, color }: { title: string; help: string; list: [string, number][]; color: (key: string) => string | undefined }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      <div className="sub" style={{ marginBottom: 10 }}>{help}</div>
      <HBars labelWidth={120} textWidth={44} rows={list.map(([k, v]) => ({ key: k, label: k, value: v, color: color(k), text: `${v}개` }))} />
    </div>
  );
}

export default async function Opportunities({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const opts = await filterOptions();
  const win = await runWindow(f);
  const opp = await opportunities(ids(win.current), f);
  const palette = await brandPalette();
  const scope = describe(f, opts.engines);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>기회 프롬프트</h1>
          <div className="sub">{win.current.length ? win.label : "선택한 기간에 공식 수집 결과가 없습니다."}{scope && ` · ${scope}`}</div>
        </div>
      </div>
      <FilterBar value={f} periods={PERIODS} engines={opts.engines} products={opts.products} />
      <div className="stack">
        {win.current.length > 0 && (
          <div className="grid g2">
            <Tile color="var(--c2)" label="경쟁사만 언급되는 프롬프트" value={`${opp.competitorOnly.length}개`} delta="콘텐츠 보강이 가장 먼저 필요한 질문" />
            <Tile color="var(--c4)" label="언급되지만 인용되지 않는 프롬프트" value={`${opp.uncited.length}개`} delta="자사 페이지가 출처로 쓰이지 않은 질문" />
          </div>
        )}
        {opp.competitorOnly.length > 0 && (
          <div className="grid g3">
            <Counts title="어떤 상품에서 빠졌나" help="경쟁사만 나온 프롬프트 수" list={tally(opp.competitorOnly.map((o) => o.product))} color={() => "var(--c7)"} />
            <Counts title="누가 그 자리에 있나" help="그 프롬프트에 언급된 경쟁사" list={tally(opp.competitorOnly.flatMap((o) => o.competitors))} color={(k) => palette.byName.get(k)} />
            <Counts title="어느 엔진에서 빠졌나" help="경쟁사만 나온 엔진" list={tally(opp.competitorOnly.flatMap((o) => o.engines))} color={() => "var(--c3)"} />
          </div>
        )}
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
