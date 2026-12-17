"use client"; // Error boundaries must be Client Components

import Link from "next/link";

/** Shown when a page or a save fails (for example, a change the signed-in role may not make). */
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="card stack" style={{ maxWidth: 560 }}>
      <h2 style={{ margin: 0 }}>요청을 처리하지 못했습니다</h2>
      <div className="sub">
        권한이 없는 작업이었거나 일시적인 오류일 수 있습니다. 내 권한은 왼쪽 아래 이름 밑에 표시됩니다.
        권한이 더 필요하면 슈퍼 어드민에게 요청하세요.
      </div>
      <div className="row">
        <button className="btn" onClick={() => retry()}>다시 시도</button>
        <Link href="/" className="btn">대시보드로</Link>
      </div>
    </div>
  );
}
