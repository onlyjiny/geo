import { Suspense } from "react";
import { AnalysisTabs } from "@/components/AnalysisTabs";
import { ANALYSIS } from "@/lib/nav";

// Shared frame for the four analysis screens: a section label and tabs between them.
export default function AnalysisLayout({ children }: { children: React.ReactNode }) {
  const fallback = (
    <nav className="tabs analysis-tabs">
      {ANALYSIS.map((t) => <a key={t.href} href={t.href}>{t.label}</a>)}
    </nav>
  );
  return (
    <>
      <div className="section-label">분석 결과</div>
      <Suspense fallback={fallback}><AnalysisTabs /></Suspense>
      <div className="analysis-body">{children}</div>
    </>
  );
}
