import { AdminOnly } from "@/components/ReadOnly";
import { NewUserForm } from "@/components/UserForms";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/roles";

export default async function NewUser() {
  if (!can((await getUser())?.role, "users.manage")) return <AdminOnly />;
  return (
    <>
      <h2 style={{ margin: 0 }}>사용자 추가</h2>
      <NewUserForm />
    </>
  );
}
