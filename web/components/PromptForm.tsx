import Link from "next/link";
import { BRAND_INTENT, DEFAULT_GROUP, DEFAULT_INTENT, GROUP_VALUES, INTENT_VALUES, INTENTS, PRODUCT_GROUPS } from "@/lib/taxonomy";

type P = { id?: number; text?: string; product_group?: string; intent?: string; importance?: number; set_type?: string; active?: boolean };

/** Add / edit form for one prompt. `action` is a server action (createPrompt or updatePrompt). */
export function PromptForm({ action, prompt = {}, cancelHref }: { action: (f: FormData) => Promise<void>; prompt?: P; cancelHref: string }) {
  const group = prompt.product_group ?? DEFAULT_GROUP;
  const intent = prompt.intent ?? DEFAULT_INTENT;
  return (
    <form action={action} className="card stack" style={{ maxWidth: 860 }}>
      {prompt.id && <input type="hidden" name="id" value={prompt.id} />}
      <label className="field">
        <span>프롬프트 문장 (사용자가 AI에 묻는 질문 그대로)</span>
        <textarea name="text" rows={3} maxLength={300} required defaultValue={prompt.text} placeholder="예: 해외주식 수수료 싼 증권사 추천해줘" />
      </label>
      <div className="form-grid">
        <label className="field">
          <span>상품군</span>
          <select name="product_group" defaultValue={group}>
            {!GROUP_VALUES.includes(group) && <option value={group}>{group} (이전 분류)</option>}
            {PRODUCT_GROUPS.map((g) => <option key={g.value} value={g.value}>{g.value} — {g.hint}</option>)}
          </select>
        </label>
        <label className="field">
          <span>질문 유형</span>
          <select name="intent" defaultValue={intent}>
            {!INTENT_VALUES.includes(intent) && <option value={intent}>{intent} (이전 분류)</option>}
            {INTENTS.map((g) => <option key={g.value} value={g.value}>{g.value}</option>)}
          </select>
          <small className="muted">자사 이름(별칭 포함)이 들어간 문장은 저장할 때 자동으로 &lsquo;{BRAND_INTENT}&rsquo;가 됩니다. 이 유형은 GEO 점수의 인식 영역에만 반영됩니다.</small>
        </label>
        <label className="field">
          <span>중요도 (0.1–3, 점수 가중치)</span>
          <input type="number" name="importance" min={0.1} max={3} step={0.1} defaultValue={prompt.importance ?? 1} />
        </label>
        <fieldset className="field">
          <legend>측정 세트</legend>
          <label className="check"><input type="radio" name="set_type" value="core" defaultChecked={(prompt.set_type ?? "core") === "core"} /> 핵심 (공식 점수)</label>
          <label className="check"><input type="radio" name="set_type" value="explore" defaultChecked={prompt.set_type === "explore"} /> 탐색 (참고)</label>
        </fieldset>
      </div>
      <label className="check"><input type="checkbox" name="active" defaultChecked={prompt.active ?? true} /> 수집 대상에 포함 (끄면 정기·세트 수집에서 빠짐)</label>
      <div className="row">
        <button className="btn primary">저장</button>
        <Link className="btn" href={cancelHref}>취소</Link>
      </div>
    </form>
  );
}
