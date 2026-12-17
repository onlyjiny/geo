import { GoTo, LoginForm } from "@/components/AuthForms";
import { getUser } from "@/lib/auth";
import { safeNext } from "@/lib/next-path";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Login({ searchParams }: { searchParams: SP }) {
  const next = (await searchParams).next;
  // Already signed in (also right after the login action, when Next.js re-renders this page):
  // go on with a full page load so the root layout draws the signed-in frame.
  const user = await getUser();
  if (user) return <GoTo to={user.must_change ? "/account/password" : safeNext(next)} />;
  return (
    <div className="auth-card card">
      <div className="logo" style={{ color: "var(--text)" }}>GEO Admin<small>한국투자증권 · 데모</small></div>
      <p className="sub">슈퍼 어드민이 만들어 준 아이디와 비밀번호로 로그인하세요.</p>
      <LoginForm next={typeof next === "string" ? next : undefined} />
    </div>
  );
}
