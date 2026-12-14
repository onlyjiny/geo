"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { BrandTerms } from "@/lib/matching";
import { TagInput } from "./TagInput";

/** Brand entity / competitor form. Matching terms = names + aliases + variants. */
export function BrandForm({ action, brand, cancel }: {
  action: (prev: string | undefined, f: FormData) => Promise<string | undefined>;
  brand?: Partial<BrandTerms>;
  cancel?: string;
}) {
  const own = Boolean(brand?.is_own);
  const [error, submit, pending] = useActionState(action, undefined);
  // Controlled, so React's reset after a failed save does not clear what was typed.
  const [name, setName] = useState(brand?.name ?? "");
  const [nameEn, setNameEn] = useState(brand?.name_en ?? "");
  return (
    <form action={submit} className="stack">
      {brand?.id && <input type="hidden" name="id" value={brand.id} />}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="card stack">
        <div className="card-head">
          <div>
            <h2>{own ? "공식 브랜드명" : "경쟁사 이름"}</h2>
            <div className="sub">언급 매칭의 기준입니다. 답변에 아래 표기 중 하나라도 나오면 이 브랜드가 언급된 것으로 봅니다.</div>
          </div>
        </div>
        <div className="grid g2">
          <label className="field"><span>국문</span>
            <input type="text" name="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={own ? "한국투자증권" : "예: 키움증권"} />
          </label>
          <label className="field"><span>영문</span>
            <input type="text" name="name_en" value={nameEn} onChange={(e) => setNameEn(e.target.value)} placeholder="예: Kiwoom Securities" />
          </label>
        </div>
        <div className="field"><span>별칭 · 약칭</span>
          <TagInput name="aliases" label="별칭" initial={brand?.aliases ?? []} placeholder="예: 한투 (Enter로 추가)" />
        </div>
        <div className="field"><span>오타 · 띄어쓰기 변형</span>
          <TagInput name="variants" label="변형 표기" initial={brand?.variants ?? []} placeholder="예: 한국 투자증권" />
        </div>
        {own && (
          <div className="field"><span>상품 · 서비스명 (답변에서 어떤 상품이 함께 언급되는지 기록)</span>
            <TagInput name="products" label="상품" initial={brand?.products ?? []} placeholder="예: 중개형 ISA" />
          </div>
        )}
        <div className="field"><span>공식 도메인 (이 도메인이 출처로 인용되면 &lsquo;{own ? "자사" : "이 경쟁사"} 인용&rsquo;으로 집계)</span>
          <TagInput name="domains" label="도메인" domain initial={brand?.domains ?? []} placeholder="예: truefriend.com" />
        </div>
        <div className="row">
          <button className="btn primary" disabled={pending}>{pending ? "저장 중…" : "저장"}</button>
          {cancel && <Link className="btn" href={cancel}>취소</Link>}
        </div>
      </div>
    </form>
  );
}
