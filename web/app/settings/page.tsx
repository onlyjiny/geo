import "@/lib/env";
import { connection } from "next/server";
import { sql } from "@/lib/db";

export default async function Settings() {
  await connection();
  const engines = await sql()`select * from engines order by sort_order`;
  const brands = await sql()`select * from brands where project_id = 1 order by is_own desc, id`;
  const trigger = process.env.GITHUB_TOKEN && process.env.GITHUB_REPO
    ? `GitHub Actions (${process.env.GITHUB_REPO})`
    : process.env.LOCAL_WORKER === "1" ? "로컬 워커 (이 컴퓨터에서 실행)" : "설정 안 됨 — 수동 실행은 대기열에만 들어갑니다";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>설정</h1>
          <div className="sub">데모에서는 읽기 전용입니다. 값은 db/seed.sql과 환경 변수로 바꿉니다.</div>
        </div>
      </div>
      <div className="stack">
        <div className="card">
          <h2>AI 엔진·채널</h2>
          <table>
            <thead><tr><th>엔진</th><th>채널</th><th>상태</th><th className="num">호출당 예상 비용</th></tr></thead>
            <tbody>
              {engines.map((e) => (
                <tr key={e.code}>
                  <td>{e.label}</td>
                  <td>{e.channel === "api" ? "공식 API" : "화면 결과 (수집 대행)"}</td>
                  <td>{e.enabled ? <span className="badge green">켜짐</span> : <span className="badge">키 없음</span>}</td>
                  <td className="num">${Number(e.unit_cost_usd).toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub">상태는 워커가 실행될 때 API 키 유무로 갱신됩니다. Perplexity·Copilot 화면 결과는 수집 대행이 지원하지 않아 데모에서 빠졌습니다.</p>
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
        </div>
        <div className="card">
          <h2>수집 실행 방식</h2>
          <p>{trigger}</p>
          <p className="sub">
            샘플 수 {process.env.SAMPLES ?? 3}회 · 월 사용 한도 ${process.env.MONTHLY_BUDGET_USD ?? 100}
          </p>
        </div>
      </div>
    </>
  );
}
