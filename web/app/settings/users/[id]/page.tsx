import { notFound } from "next/navigation";
import { AdminOnly } from "@/components/ReadOnly";
import { EditUserForm, ResetPasswordForm } from "@/components/UserForms";
import { getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { can } from "@/lib/roles";

export default async function EditUser({ params }: { params: Promise<{ id: string }> }) {
  const me = await getUser();
  if (!can(me?.role, "users.manage")) return <AdminOnly />;
  const id = Number((await params).id);
  const [u] = id ? await sql()`select id, login, name, role, active from users where id = ${id}` : [];
  if (!u) notFound();
  return (
    <>
      <h2 style={{ margin: 0 }}>{u.name} ({u.login})</h2>
      <EditUserForm user={{ id: u.id, login: u.login, name: u.name, role: u.role, active: u.active }} self={u.id === me!.id} />
      {u.id !== me!.id && <ResetPasswordForm id={u.id} />}
      {u.id === me!.id && <div className="sub">본인 비밀번호는 왼쪽 아래 ‘비밀번호 변경’에서 바꿉니다.</div>}
    </>
  );
}
