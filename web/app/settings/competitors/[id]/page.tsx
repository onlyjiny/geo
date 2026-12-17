import { Guard } from "@/components/ReadOnly";
import { allowed } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BrandForm } from "@/components/BrandForm";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Flash } from "@/components/Flash";
import { sql } from "@/lib/db";
import type { BrandTerms } from "@/lib/matching";
import { deleteCompetitor, saveBrand } from "../../brand/actions";

export default async function EditCompetitor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  await connection();
  const id = Number((await params).id);
  const { msg } = await searchParams;
  const [b] = await sql()<BrandTerms[]>`
    select id, name, name_en, aliases, variants, products, domains, is_own, tracked
    from brands where id = ${id} and project_id = 1 and not is_own`;
  if (!b) notFound();
  return (
    <>
      <div className="row between">
        <div className="sub"><Link href="/settings/competitors">경쟁사</Link> / {b.name}</div>
        {(await allowed("competitors.delete")) && <ConfirmButton
          action={deleteCompetitor}
          id={id}
          text={`'${b.name}'을(를) 삭제할까요? 지난 수집의 이 회사 SOV 기록도 함께 지워집니다. 기록을 남기려면 삭제 대신 추적을 끄세요.`}
        />}
      </div>
      <Flash msg={msg} />
      <Guard perm="competitors.edit"><BrandForm action={saveBrand} brand={b} cancel="/settings/competitors" /></Guard>
    </>
  );
}
