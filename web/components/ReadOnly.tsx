import { getUser } from "@/lib/auth";
import { can, roleLabel, type Perm } from "@/lib/roles";

/**
 * Wraps editing controls: without the permission they are shown disabled, with a note.
 * The server actions check the same permission, so this is only for clarity.
 */
export async function Guard({ perm, children, note }: { perm: Perm; children: React.ReactNode; note?: string }) {
  const u = await getUser();
  if (can(u?.role, perm)) return <>{children}</>;
  return (
    <fieldset disabled className="readonly stack">
      <div className="readonly-note">
        {note ?? `보기 전용입니다. ${roleLabel(u?.role ?? "viewer")} 권한으로는 이 항목을 바꿀 수 없습니다.`}
      </div>
      {children}
    </fieldset>
  );
}

export function AdminOnly() {
  return <div className="card">슈퍼 어드민만 볼 수 있는 메뉴입니다.</div>;
}
