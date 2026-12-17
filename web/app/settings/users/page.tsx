import Link from "next/link";
import { connection } from "next/server";
import { AdminOnly } from "@/components/ReadOnly";
import { getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { can, roleLabel, ROLES } from "@/lib/roles";

type SP = Promise<Record<string, string | string[] | undefined>>;
const when = (d: Date | null) => (d ? new Date(d).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }) : "–");

export default async function Users({ searchParams }: { searchParams: SP }) {
  await connection();
  const me = await getUser();
  if (!can(me?.role, "users.manage")) return <AdminOnly />;
  const saved = (await searchParams).saved;
  const users = await sql()`
    select id, login, name, role, active, must_change, last_login_at, created_at, created_by,
           (locked_until is not null and locked_until > now()) as locked
    from users order by active desc, case role when 'admin' then 0 when 'operator' then 1 else 2 end, login`;
  return (
    <>
      <div className="card">
        <div className="page-head" style={{ marginBottom: 8 }}>
          <div>
            <h2 style={{ margin: 0 }}>사용자 관리</h2>
            <div className="sub">가입 없이 슈퍼 어드민이 계정을 만들고 임시 비밀번호를 전달합니다.</div>
          </div>
          <Link href="/settings/users/new" className="btn primary">사용자 추가</Link>
        </div>
        {saved && <div className="notice" style={{ marginBottom: 8 }}>{saved === "1" ? "저장했습니다." : String(saved)}</div>}
        <table>
          <thead>
            <tr><th>아이디</th><th>이름</th><th>권한</th><th>상태</th><th>마지막 로그인</th><th>만든 날 · 만든 사람</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.active ? undefined : "muted"}>
                <td><Link href={`/settings/users/${u.id}`}>{u.login}</Link>{u.id === me!.id && <span className="muted"> (나)</span>}</td>
                <td>{u.name}</td>
                <td style={{ whiteSpace: "nowrap" }}><span className={`badge${u.role === "admin" ? " blue" : u.role === "operator" ? " green" : ""}`}>{roleLabel(u.role)}</span></td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {!u.active ? <span className="badge">사용 중지</span>
                    : u.locked ? <span className="badge red">잠김</span>
                    : u.must_change ? <span className="badge amber">임시 비밀번호</span>
                    : "사용 중"}
                </td>
                <td>{when(u.last_login_at)}</td>
                <td className="sub">{when(u.created_at)} · {u.created_by ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>권한별로 할 수 있는 일</h2>
        <table>
          <thead><tr><th>권한</th><th>할 수 있는 일</th></tr></thead>
          <tbody>
            {ROLES.map((r) => <tr key={r.value}><td style={{ width: 140 }}><b>{r.label}</b></td><td>{r.desc}</td></tr>)}
          </tbody>
        </table>
        <div className="sub" style={{ marginTop: 8 }}>
          수집 실행자는 엔진·수집 스케줄·사용량 한도·API 키·수집 모드·경쟁사 삭제·사용자 관리를 바꿀 수 없습니다 (보기만 가능).
        </div>
      </div>
    </>
  );
}
