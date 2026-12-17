import type { Metadata } from "next";
import Link from "next/link";
import { SideNav } from "@/components/SideNav";
import { getUser } from "@/lib/auth";
import { roleLabel } from "@/lib/roles";
import "./globals.css";

export const metadata: Metadata = { title: "GEO Admin", description: "AI 검색 노출 평가 (데모)" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  // Login page, and the forced password change after a temporary password: no menu.
  if (!user || user.must_change) {
    return (
      <html lang="ko">
        <body>
          <main className="auth-page">{children}</main>
        </body>
      </html>
    );
  }
  return (
    <html lang="ko">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <Link href="/" className="logo">
              GEO Admin<small>한국투자증권 · 데모</small>
            </Link>
            <SideNav user={{ name: user.name, login: user.login, role: roleLabel(user.role) }} />
          </aside>
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
