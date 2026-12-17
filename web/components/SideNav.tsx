"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/account/actions";
import { ANALYSIS } from "@/lib/nav";

type Item = { href: string; label: string; match: string[]; children?: { href: string; label: string }[] };

const NAV: Item[] = [
  { href: "/", label: "대시보드", match: ["/"] },
  { href: "/prompts", label: "프롬프트", match: ["/prompts"] },
  { href: "/score", label: "분석 결과", match: ANALYSIS.map((a) => a.href), children: ANALYSIS },
  { href: "/runs", label: "수집 실행·이력", match: ["/runs"] },
  { href: "/settings", label: "설정", match: ["/settings"] },
];

const hit = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

export function SideNav({ user }: { user: { name: string; login: string; role: string } }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="메인 메뉴">
      {NAV.map((n) => {
        const inSection = n.match.some((m) => hit(path, m));
        const child = n.children?.find((c) => hit(path, c.href));
        return (
          <div key={n.href}>
            <Link href={n.href} className={inSection ? (child ? "section" : "active") : undefined}
                  aria-current={inSection && !child ? "page" : undefined}>
              {n.label}
            </Link>
            {n.children && (
              <div className="nav-sub">
                {n.children.map((c) => (
                  <Link key={c.href} href={c.href} className={child?.href === c.href ? "active" : undefined}
                        aria-current={child?.href === c.href ? "page" : undefined}>
                    {c.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div className="soon">컴플라이언스·사이트 진단·리포트 등은 다음 단계</div>
      <div className="me">
        <div className="me-name">{user.name} <span>({user.login})</span></div>
        <div className="me-role">{user.role}</div>
        <div className="me-links">
          <Link href="/account/password" className={hit(path, "/account/password") ? "active" : undefined}>비밀번호 변경</Link>
          <form action={logout}><button type="submit">로그아웃</button></form>
        </div>
      </div>
    </nav>
  );
}
