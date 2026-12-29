import { Guard } from "@/components/ReadOnly";
import "@/lib/env";
import Link from "next/link";
import { connection } from "next/server";
import { Flash } from "@/components/Flash";
import { sql } from "@/lib/db";
import { dt } from "@/lib/format";
import { triggerMode } from "@/lib/runs";
import { PROVIDERS } from "@/lib/engines";
import { canEncrypt, PLAIN_DEFS, SECRET_DEFS, views } from "@/lib/settings";
import { clearSetting, savePlain, saveSecret } from "../actions";

const TRIGGER = {
  github: "GitHub Actions에서 실행",
  local: "이 컴퓨터에서 워커 실행 (로컬 개발)",
  none: "실행 수단 없음 — GitHub 토큰을 입력해야 '지금 실행'이 동작합니다",
};
const WEB_KEYS = PROVIDERS.flatMap((p) => p.keys); // entered on 화면 수집 업체
const BACK = "/settings/keys";

export default async function Keys({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const [[{ on, total }], v, mode] = await Promise.all([
    sql()`select count(*) filter (where enabled)::int as on, count(*)::int as total from engines`,
    views(),
    triggerMode(),
  ]);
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
          웹 화면 수집에 쓰는 키는 <Link href="/settings/providers">화면 수집 업체</Link>에서 입력합니다.
        </p>
        <table>
          <thead><tr><th style={{ width: "28%" }}>항목</th><th style={{ width: "26%" }}>현재</th><th>새 값 입력</th></tr></thead>
          <tbody>
            {SECRET_DEFS.filter((d) => !WEB_KEYS.includes(d.key)).map((d) => {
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
                        <input type="hidden" name="_back" value={BACK} />
                        <input type="hidden" name="key" value={d.key} />
                        <input type="password" name="value" autoComplete="off" placeholder={d.placeholder ?? ""}
                               disabled={!canEncrypt()} style={{ flex: 1, minWidth: 0 }} aria-label={`${d.label} 새 값`} />
                        <button className="btn" disabled={!canEncrypt()}>저장</button>
                      </form>
                      {s.source === "saved" && (
                        <form action={clearSetting}>
                          <input type="hidden" name="_back" value={BACK} />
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
