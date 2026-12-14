"use client";

import { useState, useTransition } from "react";
import { testMatch } from "@/app/settings/brand/actions";
import type { Hit } from "@/lib/matching";

const KIND = { own: ["자사", "green"], competitor: ["경쟁사", "blue"], product: ["상품", "amber"] } as const;
const SAMPLE = "한투에서 중개형 ISA 만들면 해외 ETF도 살 수 있어요. 키움이랑 비교하면 수수료는 비슷하고 미래에셋은 연금저축이 강점입니다.";

/** "매칭 시험": shows what the analyzer would recognize in an example answer. */
export function MatchTester() {
  const [text, setText] = useState(SAMPLE);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [pending, start] = useTransition();
  const run = () => start(async () => setHits(await testMatch(text)));

  return (
    <div className="card stack">
      <div>
        <h2>매칭 시험</h2>
        <div className="sub">예문을 넣어 인식 결과를 확인합니다. 저장된 값 기준입니다.</div>
      </div>
      <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="매칭 시험 예문" />
      <div><button type="button" className="btn" onClick={run} disabled={pending || !text.trim()}>{pending ? "확인 중…" : "인식 결과 보기"}</button></div>
      {hits && (hits.length === 0
        ? <div className="sub">인식된 브랜드·상품이 없습니다.</div>
        : (
          <table>
            <thead><tr><th>답변 속 표기</th><th>인식</th></tr></thead>
            <tbody>
              {hits.map((h, i) => (
                <tr key={i}>
                  <td>{h.term}</td>
                  <td><span className={`badge ${KIND[h.kind][1]}`}>{KIND[h.kind][0]}</span> {h.kind === "product" ? "자사 상품" : h.brand}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      {hits && <div className="sub">등록되지 않은 회사 이름은 인식하지 않습니다. 상품명은 자사가 함께 언급된 답변에서만 기록합니다.</div>}
    </div>
  );
}
