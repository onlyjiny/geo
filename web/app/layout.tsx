import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = { title: "GEO Admin", description: "AI 검색 노출 평가 (데모)" };

const NAV = [
  { href: "/", label: "대시보드" },
  { href: "/score", label: "GEO Score" },
  { href: "/opportunities", label: "기회 프롬프트" },
  { href: "/prompts", label: "프롬프트" },
  { href: "/competition", label: "경쟁 분석" },
  { href: "/sources", label: "인용 소스" },
  { href: "/runs", label: "수집 실행·이력" },
  { href: "/settings", label: "설정" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <Link href="/" className="logo">
              GEO Admin<small>한국투자증권 · 데모</small>
            </Link>
            <nav className="nav">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href}>
                  {n.label}
                </Link>
              ))}
              <div className="soon">컴플라이언스·사이트 진단·리포트 등은 다음 단계</div>
            </nav>
          </aside>
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
