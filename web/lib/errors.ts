/** What to do about a collection error, in plain words. Matches the messages the worker stores. */
const HINTS: [RegExp, string][] = [
  [/HTTP 401/, "수집 업체가 키를 인정하지 않았습니다. 설정 › API 키·수집 설정에서 키를 다시 입력하세요. Honeyb는 Workspace 키가 아니라 콘솔에서 만든 플랫폼 키(hb_live_로 시작)가 필요합니다."],
  [/insufficient_credits|HTTP 402/, "수집 업체 계정의 잔액이 부족합니다. 업체 사이트에서 충전한 뒤 다시 실행하세요."],
  [/starter_limit/, "Honeyb 무료 크레딧의 한도에 걸렸습니다. 충전하면 한도가 풀립니다."],
  [/engine_unavailable|일시 중단/, "수집 업체에서 이 엔진이 잠시 멈췄습니다. 나중에 다시 실행하세요."],
  [/HTTP 429/, "호출 제한에 걸렸습니다. 잠시 뒤 다시 실행하세요."],
  [/invalid_request|HTTP 400/, "보낸 값이 올바르지 않다고 거절했습니다. 아래 원문을 개발 담당자에게 전달하세요."],
  [/자사 도메인이 필요/, "설정 › 브랜드 엔터티에서 자사 도메인을 등록하세요."],
];

export const errorHint = (error: string): string | null => HINTS.find(([re]) => re.test(error))?.[1] ?? null;
