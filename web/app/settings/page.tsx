import "@/lib/env";
import { connection } from "next/server";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";
import { triggerMode } from "@/lib/runs";
import { canEncrypt, PLAIN_DEFS, SECRET_DEFS, views } from "@/lib/settings";
import { clearSetting, savePlain, saveSecret } from "./actions";

const TRIGGER = {
  github: "GitHub Actions에서 실행",
  local: "이 컴퓨터에서 워커 실행 (로컬 개발)",
  none: "실행 수단 없음 — GitHub 토큰과 저장소를 입력해야 '지금 실행'이 동작합니다",
};

export default async function Settings({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const [engines, brands, v, mode] = await Promise.all([
    sql()`select * from engines order by sort_order`,
    sql()`select * from brands where project_id = 1 order by is_own desc, id`,
    views(),
    triggerMode(),
  ]);
  const mock = v.MOCK_MODE.value === "1";
  const disabled = (v.DISABLED_ENGINES.value ?? "").split(",").filter(Boolean);
  const plain = (k: string) => PLAIN_DEFS.find((d) => d.key === k)!;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>설정</h1>
          <div className="sub">API 키와 수집 설정은 여기서 바꿉니다. 저장한 값은 다음 수집부터 적용됩니다.</div>
        </div>
      </div>
      <div className="stack">
        {msg && <div className="notice">{msg}</div>}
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
            <div className="label">켜진 엔진</div>
            <div className="value" style={{ fontSize: 20 }}>{engines.filter((e) => e.enabled).length} / {engines.length}</div>
            <div className="delta">API 키가 있는 엔진만 켜집니다{mock && " (목업 모드는 모두 켜짐)"}</div>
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
          <table>
            <thead><tr><th style={{ width: "28%" }}>항목</th><th style={{ width: "26%" }}>현재</th><th>새 값 입력</th></tr></thead>
            <tbody>
              {SECRET_DEFS.map((d) => {
                const s = v[d.key];
                return (
                  <tr key={d.key}>
                    <td>
                      <div>{d.label}</div>
                      <div className="sub">{d.help}</div>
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
                      <div className="row">
                        <form action={saveSecret} className="row" style={{ flex: 1 }}>
                          <input type="hidden" name="key" value={d.key} />
                          <input
                            type="password"
                            name="value"
                            autoComplete="off"
                            placeholder={d.placeholder ?? ""}
                            disabled={!canEncrypt()}
                            style={{ flex: 1, minWidth: 0 }}
                            aria-label={`${d.label} 새 값`}
                          />
                          <button className="btn" disabled={!canEncrypt()}>저장</button>
                        </form>
                        {s.source === "saved" && (
                          <form action={clearSetting}>
                            <input type="hidden" name="key" value={d.key} />
                            <button className="btn danger">삭제</button>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form action={savePlain} className="card stack">
          <h2>수집 설정</h2>
          <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
            <fieldset className="field">
              <legend>수집 모드</legend>
              <label className="check"><input type="radio" name="MOCK_MODE" value="1" defaultChecked={mock} /> 목업 (가짜 답변, 비용 없음)</label>
              <label className="check"><input type="radio" name="MOCK_MODE" value="0" defaultChecked={!mock} /> 실제 수집</label>
            </fieldset>
            <label className="field">
              <span>{plain("SAMPLES").label}</span>
              <input type="number" name="SAMPLES" min={1} max={5} defaultValue={v.SAMPLES.value} />
              <span className="sub">{plain("SAMPLES").help}</span>
            </label>
            <label className="field">
              <span>{plain("MONTHLY_BUDGET_USD").label}</span>
              <input type="number" name="MONTHLY_BUDGET_USD" min={0} step="1" defaultValue={v.MONTHLY_BUDGET_USD.value} />
              <span className="sub">{plain("MONTHLY_BUDGET_USD").help}</span>
            </label>
          </div>

          <fieldset className="field">
            <legend>엔진 끄기 (키가 있어도 수집하지 않음)</legend>
            <div className="row" style={{ flexWrap: "wrap", gap: 16 }}>
              {engines.map((e) => (
                <label key={e.code} className="check">
                  <input type="checkbox" name="disabled" value={e.code} defaultChecked={disabled.includes(e.code)} /> {e.label}
                </label>
              ))}
            </div>
          </fieldset>

          <details>
            <summary>모델·저장소 (고급)</summary>
            <div className="grid g3" style={{ marginTop: 12 }}>
              {["ANALYSIS_MODEL", "CLAUDE_ENGINE_MODEL", "OPENAI_MODEL", "GEMINI_MODEL", "PERPLEXITY_MODEL", "GITHUB_REPO"].map((k) => (
                <label key={k} className="field">
                  <span>{plain(k).label}</span>
                  <input type="text" name={k} defaultValue={v[k].value} placeholder={plain(k).help} />
                  {plain(k).help && <span className="sub">{plain(k).help}</span>}
                </label>
              ))}
            </div>
          </details>
          <div><button className="btn primary">설정 저장</button></div>
        </form>

        <div className="card">
          <h2>AI 엔진·채널</h2>
          <table>
            <thead><tr><th>엔진</th><th>채널</th><th>상태</th><th className="num">호출당 예상 비용</th></tr></thead>
            <tbody>
              {engines.map((e) => (
                <tr key={e.code}>
                  <td>{e.label}</td>
                  <td>{e.channel === "api" ? "공식 API" : "화면 결과 (수집 대행)"}</td>
                  <td>
                    {e.enabled ? <span className="badge green">켜짐</span>
                      : disabled.includes(e.code) ? <span className="badge">끔</span>
                      : <span className="badge">키 없음</span>}
                  </td>
                  <td className="num">${Number(e.unit_cost_usd).toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub">Perplexity·Copilot 화면 결과는 수집 대행이 지원하지 않아 데모에서 빠졌습니다.</p>
        </div>

        <div className="card">
          <h2>브랜드·경쟁사</h2>
          <table>
            <thead><tr><th>브랜드</th><th>별칭</th><th>도메인</th></tr></thead>
            <tbody>
              {brands.map((b) => (
                <tr key={b.id}>
                  <td>{b.name} {b.is_own && <span className="badge green">자사</span>}</td>
                  <td className="sub">{b.aliases.join(", ")}</td>
                  <td className="sub">{b.domains.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub">데모에서는 읽기 전용입니다 (db/seed.sql).</p>
        </div>
      </div>
    </>
  );
}
