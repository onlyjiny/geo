import { allowed } from "@/lib/auth";
import Link from "next/link";
import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { Toggle } from "@/components/Toggle";
import { sql } from "@/lib/db";
import { pct } from "@/lib/format";
import { latestOfficialRun } from "@/lib/queries";
import { setTracked } from "../brand/actions";

export default async function Competitors({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const canEdit = await allowed("competitors.edit");
  const { msg } = await searchParams;
  const run = await latestOfficialRun();
  const rows = await sql()`
    select b.id, b.name, b.name_en, b.aliases, b.variants, b.domains, b.tracked,
           m.mention_rate::float as mention_rate, m.sov::float as sov
    from brands b left join brand_metrics m on m.brand_id = b.id and m.run_id = ${run?.id ?? 0}
    where b.project_id = 1 and not b.is_own order by b.tracked desc, b.id`;
  const tracked = rows.filter((r) => r.tracked).length;

  return (
    <>
      <Flash msg={msg} />
      <div className="card">
        <div className="card-head">
          <div>
            <h2>경쟁사</h2>
            <div className="sub">언급 매칭 기준 · 추적 중 {tracked}곳{run && ` · 언급률·SOV는 공식 수집 #${run.id} 기준`}</div>
          </div>
          {canEdit && <Link className="btn primary" href="/settings/competitors/new">+ 경쟁사 추가</Link>}
        </div>
        <div className="scroll-x"><table>
          <thead>
            <tr><th className="nowrap">경쟁사</th><th>도메인</th><th>별칭·변형</th><th className="num">언급률</th><th className="num">SOV</th><th>추적</th><th /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="sub">등록된 경쟁사가 없습니다.</td></tr>}
            {rows.map((b) => (
              <tr key={b.id} style={b.tracked ? undefined : { opacity: 0.55 }}>
                <td className="nowrap">
                  <Link href={`/settings/competitors/${b.id}`}><b>{b.name}</b></Link>
                  {b.name_en && <div className="sub">{b.name_en}</div>}
                </td>
                <td className="sub">{b.domains.join(", ") || "–"}</td>
                <td className="sub">{[...b.aliases, ...b.variants].filter((a: string) => a !== b.name).join(", ") || "–"}</td>
                <td className="num">{b.mention_rate == null ? "–" : pct(b.mention_rate)}</td>
                <td className="num">{b.sov == null ? "–" : pct(b.sov, 1)}</td>
                <td>{canEdit ? <Toggle action={setTracked} id={b.id} field="tracked" on={b.tracked} label={`${b.name} 추적`} /> : b.tracked ? "켜짐" : "꺼짐"}</td>
                <td className="nowrap"><Link href={`/settings/competitors/${b.id}`}>편집</Link></td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="sub">추적을 끄면 다음 수집부터 답변에서 이 회사를 찾지 않고, SOV 계산에서도 빠집니다. 지난 결과는 그대로 남습니다.</p>
      </div>
    </>
  );
}
