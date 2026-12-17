import Link from "next/link";
import { connection } from "next/server";
import { PromptForm } from "@/components/PromptForm";
import { Guard } from "@/components/ReadOnly";
import { createPrompt } from "../actions";

export default async function NewPrompt({ searchParams }: { searchParams: Promise<{ msg?: string; set?: string }> }) {
  await connection();
  const { msg, set } = await searchParams;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="sub"><Link href="/prompts">프롬프트</Link> / 추가</div>
          <h1>프롬프트 추가</h1>
        </div>
      </div>
      <div className="stack">
        {msg && <div className="error">{msg}</div>}
        <Guard perm="prompts.edit"><PromptForm action={createPrompt} prompt={{ set_type: set === "explore" ? "explore" : "core" }} cancelHref="/prompts" /></Guard>
      </div>
    </>
  );
}
