import { SettingsNav } from "@/components/SettingsNav";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/roles";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>설정</h1>
          <div className="sub">한국투자증권 프로젝트 · 저장한 값은 다음 수집부터 적용됩니다</div>
        </div>
      </div>
      <div className="settings">
        <SettingsNav admin={can((await getUser())?.role, "users.manage")} />
        <div className="stack" style={{ minWidth: 0 }}>{children}</div>
      </div>
    </>
  );
}
