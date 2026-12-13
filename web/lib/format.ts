export const pct = (v: unknown, digits = 0) =>
  v === null || v === undefined ? "–" : `${(Number(v) * 100).toFixed(digits)}%`;
export const num = (v: unknown, digits = 1) =>
  v === null || v === undefined ? "–" : Number(v).toFixed(digits);
export const usd = (v: unknown) => (v === null || v === undefined ? "–" : `$${Number(v).toFixed(2)}`);
export const dt = (v: unknown) =>
  v
    ? new Date(String(v)).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" })
    : "–";
export function grade(score: unknown) {
  if (score === null || score === undefined) return "–";
  const s = Number(score);
  return s >= 80 ? "A" : s >= 65 ? "B" : s >= 50 ? "C" : s >= 35 ? "D" : "F";
}
export const RUN_STATUS: Record<string, string> = {
  queued: "대기",
  running: "실행 중",
  cancel_requested: "취소 요청",
  canceled: "취소됨",
  done: "완료",
  failed: "실패",
};
export const RUN_TYPE: Record<string, string> = { scheduled: "정기", manual: "수동" };
export const SCOPE: Record<string, string> = { core: "핵심 세트", explore: "탐색 세트", selected: "선택 프롬프트" };
