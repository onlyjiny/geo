import { Guard } from "@/components/ReadOnly";
import { connection } from "next/server";
import { BrandForm } from "@/components/BrandForm";
import { Flash } from "@/components/Flash";
import { MatchTester } from "@/components/MatchTester";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";
import type { BrandTerms } from "@/lib/matching";
import { saveBrand } from "./actions";

export default async function BrandEntity({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const [own] = await sql()<(BrandTerms & { updated_at: Date | null })[]>`
    select id, name, name_en, aliases, variants, products, domains, is_own, tracked, updated_at
    from brands where project_id = 1 and is_own limit 1`;
  const [stat] = await sql()`
    select count(*)::int as n, count(*) filter (where a.own_mentioned)::int as mentioned,
           count(*) filter (where cardinality(a.products) > 0)::int as with_products
    from analyses a join responses r on r.id = a.response_id
    where r.created_at > now() - interval '30 days'`;
  const [top] = await sql()`
    select coalesce(json_agg(x order by x.n desc), '[]') as products from (
      select p as name, count(*)::int as n
      from analyses a join responses r on r.id = a.response_id, unnest(a.products) p
      where r.created_at > now() - interval '30 days' group by p order by n desc limit 6) x`;

  return (
    <>
      <Flash msg={msg} />
      <div className="split">
        <div className="stack">
          <Guard perm="brand.edit"><BrandForm action={saveBrand} brand={own} /></Guard>
          {own?.updated_at && <div className="sub">마지막 수정 {dt(own.updated_at)}</div>}
        </div>
        <div className="stack">
          <MatchTester />
          <div className="card stack">
            <h2>최근 30일 답변에서</h2>
            <table>
              <tbody>
                <tr><td>분석한 답변</td><td className="num">{stat.n.toLocaleString()}건</td></tr>
                <tr><td>자사 언급</td><td className="num">{stat.mentioned.toLocaleString()}건</td></tr>
                <tr><td>자사 상품이 함께 언급</td><td className="num">{stat.with_products.toLocaleString()}건</td></tr>
              </tbody>
            </table>
            {top.products.length > 0 && (
              <div className="chips">
                {top.products.map((p: { name: string; n: number }) => (
                  <span key={p.name} className="badge amber">{p.name} {p.n}</span>
                ))}
              </div>
            )}
            <div className="sub">표기를 바꾸면 다음 수집부터 반영됩니다. 지난 답변은 다시 분석하지 않습니다.</div>
          </div>
        </div>
      </div>
    </>
  );
}
