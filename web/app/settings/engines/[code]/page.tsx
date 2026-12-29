import { Guard } from "@/components/ReadOnly";
import { allowed } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ConfirmButton } from "@/components/ConfirmButton";
import { EngineForm } from "@/components/EngineForm";
import { Flash } from "@/components/Flash";
import { sql } from "@/lib/db";
import { MODEL_SETTING } from "@/lib/engines";
import { effective } from "@/lib/settings";
import { deleteEngine, updateEngine } from "../actions";

export default async function EditEngine({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const code = decodeURIComponent((await params).code);
  const { msg } = await searchParams;
  const [e] = await sql()`select code, label, engine, channel, adapter, model, provider, samples, unit_cost_usd::float as unit_cost_usd, builtin from engines where code = ${code}`;
  if (!e) notFound();
  const [{ n }] = await sql()`select count(*)::int as n from responses where engine_code = ${code}`;
  const s = await effective();
  const def = MODEL_SETTING[e.adapter] ? s[MODEL_SETTING[e.adapter]] : "";
  return (
    <>
      <div className="row between">
        <div className="sub"><Link href="/settings/engines">AI 엔진·채널</Link> / {e.label}</div>
        {!e.builtin && n === 0 && (await allowed("engines.edit")) && <ConfirmButton action={deleteEngine} id={code} text={`'${e.label}' 엔진을 삭제할까요?`} />}
      </div>
      <Flash msg={msg} />
      <Guard perm="engines.edit"><EngineForm
        action={updateEngine}
        engine={{ code: e.code, label: e.label, engine: e.engine, channel: e.channel, adapter: e.adapter, model: e.model, provider: e.provider, samples: e.samples, unit_cost_usd: e.unit_cost_usd }}
        defaults={{ samples: s.SAMPLES, models: { [e.adapter]: def }, provider: s.WEB_PROVIDER }}
      /></Guard>
      <div className="sub">
        수집한 응답 {n.toLocaleString()}건 · {e.builtin ? "기본 엔진은 삭제 대신 사용을 끕니다." : n > 0 ? "수집 기록이 있어 삭제 대신 사용을 끕니다." : ""}
      </div>
    </>
  );
}
