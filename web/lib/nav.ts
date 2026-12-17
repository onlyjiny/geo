/** Screens under the "분석 결과" menu, shared by the side menu and the analysis tabs. */
// filters: the screen has the 기간·엔진·채널·상품 filter bar, so tabs carry those filters to it.
export const ANALYSIS: { href: string; label: string; filters: boolean }[] = [
  { href: "/score", label: "GEO 점수", filters: true },
  { href: "/opportunities", label: "기회 프롬프트", filters: true },
  { href: "/competition", label: "경쟁 분석", filters: false },
  { href: "/sources", label: "인용 소스", filters: true },
  { href: "/audit", label: "사이트 진단", filters: false },
];
