import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { DeletePromptButton } from "@/components/PromptTable";
import { PromptForm } from "@/components/PromptForm";
import { Guard } from "@/components/ReadOnly";
import { allowed } from "@/lib/auth";
import { sql } from "@/lib/db";
import { updatePrompt } from "../../actions";

export default async function EditPrompt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const id = Number((await params).id);
  const { msg } = await searchParams;
  const [p] = await sql()`select id, text, product_group, intent, importance::float as importance, set_type, active, deleted_at from prompts where id = ${id}`;
  if (!p) notFound();
  const [{ n }] = await sql()`select count(*)::int as n from responses where prompt_id = ${id}`;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="sub"><Link href="/prompts">프롬프트</Link> / <Link href={`/prompts/${id}`}>상세</Link> / 수정</div>
          <h1>프롬프트 수정</h1>
        </div>
        {!p.deleted_at && (await allowed("prompts.edit")) && <DeletePromptButton id={id} />}
      </div>
      <div className="stack">
        {msg && <div className="error">{msg}</div>}
        {n > 0 && (
          <div className="notice">
            이 프롬프트로 수집한 응답이 {n}건 있습니다. 문장을 크게 바꾸면 이전 결과와 비교가 어려워지니, 다른 질문이라면 새로 추가하는 편이 좋습니다.
          </div>
        )}
        <Guard perm="prompts.edit"><PromptForm action={updatePrompt} prompt={p} cancelHref={`/prompts/${id}`} /></Guard>
      </div>
    </>
  );
}
