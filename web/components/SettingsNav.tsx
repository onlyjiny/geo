"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/settings/brand", label: "브랜드 엔터티" },
  { href: "/settings/competitors", label: "경쟁사" },
  { href: "/settings/engines", label: "AI 엔진·채널" },
  { href: "/settings/providers", label: "화면 수집 업체" },
  { href: "/settings/schedule", label: "수집 스케줄" },
  { href: "/settings/usage", label: "사용량" },
  { href: "/settings/keys", label: "API 키·수집 모드" },
];

export function SettingsNav({ admin }: { admin: boolean }) {
  const path = usePathname();
  return (
    <nav className="subnav" aria-label="설정 메뉴">
      {(admin ? [...ITEMS, { href: "/settings/users", label: "사용자 관리" }] : ITEMS).map((i) => (
        <Link key={i.href} href={i.href} className={path.startsWith(i.href) ? "active" : undefined}
              aria-current={path.startsWith(i.href) ? "page" : undefined}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
