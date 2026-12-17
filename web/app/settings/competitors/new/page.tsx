import { Guard } from "@/components/ReadOnly";
import Link from "next/link";
import { BrandForm } from "@/components/BrandForm";
import { Flash } from "@/components/Flash";
import { saveBrand } from "../../brand/actions";

export default async function NewCompetitor({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  return (
    <>
      <div className="sub"><Link href="/settings/competitors">경쟁사</Link> / 추가</div>
      <Flash msg={msg} />
      <Guard perm="competitors.edit"><BrandForm action={saveBrand} cancel="/settings/competitors" /></Guard>
    </>
  );
}
