"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ANALYSIS } from "@/lib/nav";


// Filters that every analysis tab understands; carried over when switching tabs.
const KEEP = ["period", "engine", "channel", "product"];

export function AnalysisTabs() {
  const path = usePathname();
  const sp = useSearchParams();
  const qs = new URLSearchParams();
  for (const k of KEEP) {
    const v = sp.get(k);
    if (v) qs.set(k, v);
  }
  const suffix = qs.size ? `?${qs}` : "";
  return (
    <nav className="tabs analysis-tabs" aria-label="분석 결과">
      {ANALYSIS.map((t) => {
        const active = path === t.href || path.startsWith(t.href + "/");
        return (
          <Link key={t.href} href={t.filters ? t.href + suffix : t.href} className={active ? "active" : undefined}
                aria-current={active ? "page" : undefined}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
