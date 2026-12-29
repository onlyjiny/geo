import { Guard } from "@/components/ReadOnly";
import Link from "next/link";
import { connection } from "next/server";
import { EngineForm } from "@/components/EngineForm";
import { Flash } from "@/components/Flash";
import { MODEL_SETTING } from "@/lib/engines";
import { effective } from "@/lib/settings";
import { createEngine } from "../actions";

export default async function NewEngine({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const { msg } = await searchParams;
  const s = await effective();
  const models = Object.fromEntries(Object.entries(MODEL_SETTING).map(([a, k]) => [a, s[k]]));
  return (
    <>
      <div className="sub"><Link href="/settings/engines">AI 엔진·채널</Link> / 엔진 추가</div>
      <Flash msg={msg} />
      <Guard perm="engines.edit"><EngineForm action={createEngine} defaults={{ samples: s.SAMPLES, models, provider: s.WEB_PROVIDER }} /></Guard>
      <div className="card sub">
        같은 엔진을 모델만 바꿔 여러 개 추가할 수 있습니다 (예: Claude Opus와 Claude Sonnet을 나란히 비교).
        추가한 엔진은 필요한 API 키가 있을 때 수집됩니다.
      </div>
    </>
  );
}
