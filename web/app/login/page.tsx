import { redirect } from "next/navigation";
import { LoginForm } from "@/components/AuthForms";
import { getUser } from "@/lib/auth";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Login({ searchParams }: { searchParams: SP }) {
  if (await getUser()) redirect("/");
  const next = (await searchParams).next;
  return (
    <div className="auth-card card">
      <div className="logo" style={{ color: "var(--text)" }}>GEO Admin<small>한국투자증권 · 데모</small></div>
      <p className="sub">슈퍼 어드민이 만들어 준 아이디와 비밀번호로 로그인하세요.</p>
      <LoginForm next={typeof next === "string" ? next : undefined} />
    </div>
  );
}
