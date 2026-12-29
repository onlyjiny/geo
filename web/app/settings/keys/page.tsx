import { Guard } from "@/components/ReadOnly";
import "@/lib/env";
import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";
import { triggerMode } from "@/lib/runs";
import { ProviderForm } from "@/components/ProviderForm";
import { DEFAULT_PROVIDER, providerOf, PROVIDERS } from "@/lib/engines";
import { canEncrypt, PLAIN_DEFS, SECRET_DEFS, views, type Def } from "@/lib/settings";
import { clearSetting, savePlain, saveProvider, saveSecret, testHoneyb } from "../actions";

const TRIGGER = {
  github: "GitHub Actions에서 실행",
  local: "이 컴퓨터에서 워커 실행 (로컬 개발)",
  none: "실행 수단 없음 — GitHub 토큰을 입력해야 '지금 실행'이 동작합니다",
};
const def = (k: string) => SECRET_DEFS.find((d) => d.key === k)!;
/** Every key on one table, grouped by what it is for. */
const GROUPS: { id: string; title: string; note: string; keys: Def[] }[] = [
  { id: "api", title: "API 수집", note: "AI 회사의 공식 API로 질문합니다. 쓸 엔진의 키만 넣으면 됩니다.",
    keys: ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "PERPLEXITY_API_KEY"].map(def) },
  { id: "web", title: "웹 화면 수집", note: "수집 업체를 통해 실제 화면의 답변을 가져옵니다. 사용할 업체의 키만 넣으면 됩니다.",
    keys: PROVIDERS.flatMap((p) => p.keys.map((k) => ({ ...def(k), help: `AI 화면 ${Object.keys(p.cost).length}종 수집` }))) },
  { id: "run", title: "수집 실행", note: "배포된 사이트에서 '지금 실행' 버튼을 쓸 때 필요합니다.", keys: [def("GITHUB_TOKEN")] },
];
const BACK = "/settings/keys";

export default async function Keys({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const [[{ on, total }], v, mode, engines] = await Promise.all([
    sql()`select count(*) filter (where enabled)::int as on, count(*)::int as total from engines`,
    views(),
    triggerMode(),
    sql()<{ code: string; label: string; adapter: string; provider: string | null }[]>`
      select code, label, adapter, provider from engines where channel = 'browser' and active order by sort_order`,
  ]);
  const has = (k: string) => v[k].source !== "none" && !v[k].broken;
  const current = providerOf(v.WEB_PROVIDER.value)?.key ?? DEFAULT_PROVIDER;
  const ready = PROVIDERS.filter((p) => p.keys.every(has)).map((p) => p.key);
  const using = new Set(engines.map((e) => e.provider || current)); // providers some engine collects with
  const mock = v.MOCK_MODE.value === "1";
  const plain = (k: string) => PLAIN_DEFS.find((d) => d.key === k)!;

  return (
    <Guard perm="system.edit" note="보기 전용입니다. API 키와 수집 모드는 슈퍼 어드민만 바꿀 수 있습니다.">
      <Flash msg={msg} />
      {!canEncrypt() && (
        <div className="error">
          서버 환경 변수 SETTINGS_SECRET이 없어 API 키를 저장할 수 없습니다. 배포 환경(Vercel·GitHub Actions)에 같은 값을 넣어 주세요.
        </div>
      )}

      <div className="grid g3">
        <div className="card kpi">
          <div className="label">수집 모드</div>
          <div className="value" style={{ fontSize: 20 }}>{mock ? "목업 (가짜 답변)" : "실제 수집"}</div>
          <div className="delta">{mock ? "AI 엔진을 호출하지 않아 비용이 들지 않습니다" : "켜진 엔진의 API를 실제로 호출합니다"}</div>
        </div>
        <div className="card kpi">
          <div className="label">수집 가능한 엔진</div>
          <div className="value" style={{ fontSize: 20 }}>{on} / {total}</div>
          <div className="delta">사용 중이고 API 키가 있는 엔진{mock && " (목업 모드는 키 없이 모두 가능)"}</div>
        </div>
        <div className="card kpi">
          <div className="label">&lsquo;지금 실행&rsquo; 방식</div>
          <div className="value" style={{ fontSize: 16, marginTop: 8 }}>{TRIGGER[mode]}</div>
        </div>
      </div>

      <div className="card">
        <h2>API 키</h2>
        <p className="sub" style={{ marginTop: -6 }}>
          키는 암호화해 DB에 저장하고, 화면에는 끝 4자리만 보여 줍니다. 저장한 키가 서버 환경 변수보다 우선합니다.
        </p>
        <table style={{ tableLayout: "fixed" }}>
          <thead><tr><th style={{ width: "28%" }}>항목</th><th style={{ width: "26%" }}>현재</th><th>새 값 입력</th></tr></thead>
          {GROUPS.map((g) => (
          <tbody key={g.id} id={g.id}>
            <tr><th colSpan={3} scope="rowgroup" style={{ background: "#fafbfc", paddingTop: 14 }}>
              <b style={{ color: "var(--text)", fontSize: 14 }}>{g.title}</b> <span className="sub">{g.note}</span>
            </th></tr>
            {g.keys.map((d) => {
              const owner = PROVIDERS.find((p) => p.keys.includes(d.key));
              const s = v[d.key];
              return (
                <tr key={d.key}>
                  <td>
                    <div>{d.label} {owner && using.has(owner.key) && <span className="badge blue">사용 중</span>}</div>
                    <div className="sub">{d.help}</div>
                    {d.key === "HONEYB_API_KEY" && has(d.key) && (
                      <form action={testHoneyb}><button className="btn" style={{ marginTop: 6, padding: "4px 10px", fontSize: 13 }}>키 확인</button></form>
                    )}
                  </td>
                  <td>
                    {s.source === "saved" && !s.broken && (
                      <>
                        <span className="badge green">저장됨</span> <code>{s.masked}</code>
                        <div className="sub">{s.updatedBy} · {s.updatedAt ? dt(s.updatedAt) : ""}</div>
                      </>
                    )}
                    {s.broken && <span className="badge red">복호화 실패 — 다시 입력하세요</span>}
                    {s.source === "env" && (<><span className="badge blue">서버 환경 변수</span> <code>{s.masked}</code></>)}
                    {s.source === "none" && <span className="badge">없음</span>}
                  </td>
                  <td>
                    <div className="row" style={{ flexWrap: "nowrap" }}>
                      <form action={saveSecret} className="row" style={{ flex: 1, minWidth: 0, flexWrap: "nowrap" }}>
                        <input type="hidden" name="_back" value={BACK} />
                        <input type="hidden" name="key" value={d.key} />
                        <input type="password" name="value" autoComplete="off" placeholder={d.placeholder ?? ""}
                               disabled={!canEncrypt()} style={{ flex: 1, minWidth: 0, width: "100%" }} aria-label={`${d.label} 새 값`} />
                        <button className="btn" style={{ whiteSpace: "nowrap" }} disabled={!canEncrypt()}>저장</button>
                      </form>
                      {s.source === "saved" && (
                        <form action={clearSetting}>
                          <input type="hidden" name="_back" value={BACK} />
                          <input type="hidden" name="key" value={d.key} />
                          <button className="btn danger" style={{ whiteSpace: "nowrap" }}>삭제</button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          ))}
        </table>
      </div>

      <ProviderForm key={current} action={saveProvider} current={current} ready={ready} engines={engines.map((e) => ({ ...e }))} />

      <form action={savePlain} className="card stack">
        <input type="hidden" name="_back" value={BACK} />
        <h2>수집 모드</h2>
        <div className="choice">
          <label><input type="radio" name="MOCK_MODE" value="1" defaultChecked={mock} /> 목업 — 가짜 답변으로 흐름만 확인 (비용 없음)</label>
          <label><input type="radio" name="MOCK_MODE" value="0" defaultChecked={!mock} /> 실제 수집 — 켜진 엔진을 실제로 호출</label>
        </div>
        <details>
          <summary>분석 모델·저장소 (고급)</summary>
          <div className="grid g2" style={{ marginTop: 12 }}>
            {["ANALYSIS_MODEL", "GITHUB_REPO"].map((k) => (
              <label key={k} className="field">
                <span>{plain(k).label}</span>
                <input type="text" name={k} defaultValue={v[k].value} />
                {plain(k).help && <span className="sub">{plain(k).help}</span>}
              </label>
            ))}
          </div>
          <p className="sub">엔진별 수집 모델은 AI 엔진·채널 화면에서 바꿉니다.</p>
        </details>
        <div><button className="btn primary">저장</button></div>
      </form>
    </Guard>
  );
}
