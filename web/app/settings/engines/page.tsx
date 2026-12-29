import { allowed } from "@/lib/auth";
import Link from "next/link";
import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { Toggle } from "@/components/Toggle";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";
import { CHANNEL_LABEL, MODEL_SETTING, providerOf, routeOf } from "@/lib/engines";
import { effective } from "@/lib/settings";
import { setEngineActive } from "./actions";

export default async function Engines({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const canEdit = await allowed("engines.edit");
  const { msg } = await searchParams;
  const s = await effective();
  const rows = await sql()`
    select e.*, e.unit_cost_usd::float as unit,
      (select r.model from responses r where r.engine_code = e.code and r.model is not null order by r.id desc limit 1) as seen_model,
      (select max(r.created_at) from responses r where r.engine_code = e.code) as last_at
    from engines e order by e.sort_order, e.code`;
  const since = await sql()`
    select engine_code, model, min(created_at) as first_at from responses
    where model is not null group by engine_code, model`;
  const firstSeen = (code: string, model: string | null) => since.find((x) => x.engine_code === code && x.model === model)?.first_at;
  const mock = s.MOCK_MODE === "1";

  const status = (e: (typeof rows)[number]) => {
    if (!e.active) return <span className="badge">꺼짐</span>;
    if (e.enabled) return <span className="badge green">수집 가능</span>;
    const route = routeOf({ adapter: e.adapter, provider: e.provider }, s.WEB_PROVIDER);
    if (!route) return <Link href={`/settings/engines/${e.code}`}><span className="badge red" title="편집에서 다른 수집 업체를 고르세요">업체 미지원</span></Link>;
    return <Link href={route.provider ? "/settings/keys#web" : "/settings/keys#api"}><span className="badge amber" title={route.keys.join(", ")}>키 필요</span></Link>;
  };

  return (
    <>
      <Flash msg={msg} />
      <div className="card">
        <div className="card-head">
          <div>
            <h2>AI 엔진·수집 채널</h2>
            <div className="sub">
              API가 있는 엔진은 API와 웹 화면을 함께 수집할 수 있습니다. 두 답변은 같다고 보장할 수 없어 채널별로 따로 기록합니다.
              {mock && " 지금은 목업 모드라 키 없이도 수집 가능으로 표시됩니다."}
            </div>
          </div>
          {canEdit && <Link className="btn primary" href="/settings/engines/new">+ 엔진 추가</Link>}
        </div>
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>엔진</th><th>채널</th><th>설정한 모델</th><th>기록된 모델</th>
                <th className="num">샘플 수</th><th className="num">호출당 비용</th><th>상태</th><th>사용</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const def = MODEL_SETTING[e.adapter] ? s[MODEL_SETTING[e.adapter]] : null;
                const changed = firstSeen(e.code, e.seen_model);
                return (
                  <tr key={e.code} style={e.active ? undefined : { opacity: 0.55 }}>
                    <td className="nowrap">
                      <Link href={`/settings/engines/${e.code}`}><b>{e.label}</b></Link>
                      <div className="sub">{e.engine}{!e.builtin && " · 추가한 엔진"}</div>
                    </td>
                    <td><span className={`badge ${e.channel === "api" ? "blue" : ""}`}>{CHANNEL_LABEL[e.channel as "api" | "browser"]}</span>
                      {e.channel === "browser" && <div className="sub">{providerOf(e.provider || s.WEB_PROVIDER)?.name ?? "-"}{!e.provider && " (기본)"}</div>}
                    </td>
                    <td className="sub">{e.channel === "api" ? (e.model ?? `기본 (${def})`) : "서비스 기본 모델"}</td>
                    <td className="sub">
                      {e.seen_model ? <>{e.seen_model}{changed && <div>{dt(changed)}부터</div>}</> : "아직 없음"}
                    </td>
                    <td className="num">{e.samples ?? `${s.SAMPLES} (기본)`}</td>
                    <td className="num">${e.unit.toFixed(4)}</td>
                    <td>{status(e)}</td>
                    <td>{canEdit ? <Toggle action={setEngineActive} id={e.code} field="active" on={e.active} label={`${e.label} 사용`} /> : e.active ? "켜짐" : "꺼짐"}</td>
                    <td className="nowrap"><Link href={`/settings/engines/${e.code}`}>편집</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="sub">
          기록된 모델은 수집할 때마다 응답에 남긴 모델 버전입니다. 답변이 갑자기 바뀌었다면 모델이 바뀌었는지 먼저 확인하세요.
          웹 화면을 수집하는 업체는 <Link href="/settings/keys">API 키·수집 설정</Link>에서 바꾸고, 엔진 편집에서 엔진별로 다르게 고를 수 있습니다.
          Claude 웹 화면은 약관상 자동 수집이 제한되어 API로만 수집합니다.
        </p>
      </div>
    </>
  );
}
