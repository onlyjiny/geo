/** One-line result message passed back through ?msg= after a form action. */
export function Flash({ msg }: { msg?: string }) {
  if (!msg) return null;
  const bad = /(입력하세요|없습니다|사이|형식|할 수 없|이미|찾을 수|알 수 없|여야|올바르지|고르세요|실패)/.test(msg);
  return <div className={bad ? "error" : "notice"} role="status">{msg}</div>;
}
