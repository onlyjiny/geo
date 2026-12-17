import { redirect } from "next/navigation";
import { logout } from "@/app/account/actions";
import { PasswordForm } from "@/components/AuthForms";
import { getUser } from "@/lib/auth";
import { roleLabel } from "@/lib/roles";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Password({ searchParams }: { searchParams: SP }) {
  const u = await getUser();
  if (!u) redirect("/login");
  const ok = (await searchParams).ok;
  return (
    <div className={u.must_change ? "auth-card card" : undefined}>
      <div className="page-head">
        <div>
          <h1>비밀번호 변경</h1>
          <div className="sub">{u.name} ({u.login}) · {roleLabel(u.role)}</div>
        </div>
      </div>
      <div className={u.must_change ? "stack" : "card stack"} style={{ maxWidth: 480 }}>
        {u.must_change && (
          <div className="notice">임시 비밀번호로 로그인했습니다. 계속하려면 새 비밀번호로 바꾸세요.</div>
        )}
        {ok && <div className="notice">비밀번호를 바꿨습니다. 다른 브라우저의 로그인은 해제됐습니다.</div>}
        <PasswordForm />
        {u.must_change && (
          <form action={logout}><button className="btn">로그아웃</button></form>
        )}
      </div>
    </div>
  );
}
