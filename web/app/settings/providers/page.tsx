import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { ProviderForm } from "@/components/ProviderForm";
import { Guard } from "@/components/ReadOnly";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";
import { DEFAULT_PROVIDER, providerOf, PROVIDERS, screenName } from "@/lib/engines";
import { canEncrypt, SECRET_DEFS, views } from "@/lib/settings";
import { clearSetting, saveProvider } from "../actions";

export default async function Providers({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const [v, engines] = await Promise.all([
    views(),
    sql()<{ code: string; label: string; adapter: string; provider: string | null }[]>`
      select code, label, adapter, provider from engines where channel = 'browser' and active order by sort_order`,
  ]);
  const current = providerOf(v.WEB_PROVIDER.value)?.key ?? DEFAULT_PROVIDER;
  const has = (k: string) => v[k].source !== "none" && !v[k].broken;
  const def = (k: string) => SECRET_DEFS.find((d) => d.key === k)!;
  const fields = Object.fromEntries(PROVIDERS.map((p) => [p.key, p.keys.map((k) => ({
    key: k, label: def(k).label, placeholder: def(k).placeholder, stored: has(k) ? v[k].masked ?? "••••" : null,
  }))]));

  return (
    <Guard perm="system.edit" note="보기 전용입니다. 화면 수집 업체는 슈퍼 어드민만 바꿀 수 있습니다.">
      <Flash msg={msg} />
      {!canEncrypt() && <div className="error">서버 환경 변수 SETTINGS_SECRET이 없어 접속 정보를 저장할 수 없습니다.</div>}
      <ProviderForm key={current} action={saveProvider} current={current} fields={fields} engines={engines.map((e) => ({ ...e }))} canSave={canEncrypt()} />

      <div className="card">
        <h2>업체 비교</h2>
        <table>
          <thead><tr><th>화면</th>{PROVIDERS.map((p) => <th key={p.key} className="num">{p.name}</th>)}</tr></thead>
          <tbody>
            {[...new Set(PROVIDERS.flatMap((p) => Object.keys(p.cost)))].map((a) => (
              <tr key={a}>
                <td>{screenName(a)}</td>
                {PROVIDERS.map((p) => <td key={p.key} className="num">{a in p.cost ? `$${p.cost[a]}` : <span className="sub">지원 안 함</span>}</td>)}
              </tr>
            ))}
            <tr>
              <td>접속 정보</td>
              {PROVIDERS.map((p) => (
                <td key={p.key} className="num">
                  {p.keys.every(has) ? <span className="badge green">입력됨</span> : <span className="badge">없음</span>}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <p className="sub">금액은 답변 1건 기준이며 2026년 12월 각 업체 공개 가격입니다. 업체를 바꾸면 수집 조건이 달라져 점수 추이가 끊겨 보일 수 있습니다.</p>
      </div>

      {PROVIDERS.some((p) => p.keys.some((k) => v[k].source === "saved")) && (
        <div className="card">
          <h2>저장된 접속 정보</h2>
          <table>
            <tbody>
              {PROVIDERS.flatMap((p) => p.keys).filter((k) => v[k].source === "saved").map((k) => (
                <tr key={k}>
                  <td>{def(k).label}</td>
                  <td>{v[k].broken ? <span className="badge red">복호화 실패 — 다시 입력하세요</span> : <code>{v[k].masked}</code>}</td>
                  <td className="sub">{v[k].updatedBy} · {v[k].updatedAt ? dt(v[k].updatedAt!) : ""}</td>
                  <td>
                    <form action={clearSetting}>
                      <input type="hidden" name="_back" value="/settings/providers" />
                      <input type="hidden" name="key" value={k} />
                      <button className="btn danger">삭제</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Guard>
  );
}
