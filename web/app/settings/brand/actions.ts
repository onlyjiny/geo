"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, domains, list } from "@/lib/audit";
import { currentUser, requirePerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { clashes, match, type BrandTerms } from "@/lib/matching";

const PROJECT_ID = 1;

function back(path: string, msg: string): never {
  revalidatePath("/settings", "layout");
  revalidatePath("/");
  redirect(`${path}?msg=${encodeURIComponent(msg)}`);
}

async function allBrands() {
  return sql()<BrandTerms[]>`
    select id, name, name_en, aliases, variants, products, domains, is_own, tracked
    from brands where project_id = ${PROJECT_ID} order by is_own desc, id`;
}

function read(form: FormData) {
  return {
    name: String(form.get("name") ?? "").trim(),
    name_en: String(form.get("name_en") ?? "").trim() || null,
    aliases: list(form.get("aliases")),
    variants: list(form.get("variants")),
    products: list(form.get("products")),
    domains: domains(form.get("domains")),
  };
}

/**
 * Save the own brand entity or a competitor (FR-SET-02/03).
 * Returns an error message (the form keeps what was typed) or redirects on success.
 */
export async function saveBrand(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  const own = Number(form.get("id")) ? (await sql()`select is_own from brands where id = ${Number(form.get("id"))}`)[0]?.is_own : false;
  try {
    await requirePerm(own ? "brand.edit" : "competitors.edit");
  } catch (e) {
    return e instanceof Error ? e.message : "권한이 없습니다.";
  }
  const id = Number(form.get("id") ?? 0);
  const isNew = !id;
  const f = read(form);
  if (!f.name) return "브랜드명을 입력하세요.";
  const brands = await allBrands();
  const me = brands.find((b) => b.id === id);
  if (!isNew && !me) return "브랜드를 찾을 수 없습니다.";
  const others = brands.filter((b) => b.id !== id);
  if (others.some((b) => b.name === f.name)) return `'${f.name}' 브랜드가 이미 있습니다.`;
  const clash = clashes([f.name, f.name_en ?? "", ...f.aliases, ...f.variants].filter(Boolean), others);
  if (clash.length) return `다른 브랜드와 겹치는 표기가 있어 저장할 수 없습니다: ${clash.join(", ")}. 한 표기는 한 브랜드에만 둘 수 있습니다.`;
  const by = await currentUser();
  const products = me?.is_own ? f.products : [];

  if (isNew) {
    const [row] = await sql()`
      insert into brands (project_id, name, name_en, is_own, aliases, variants, products, domains, tracked)
      values (${PROJECT_ID}, ${f.name}, ${f.name_en}, false, ${f.aliases}, ${f.variants}, ${[]}, ${f.domains}, true)
      returning id`;
    await audit(by, "competitor.create", { id: row.id, name: f.name });
    back("/settings/competitors", `경쟁사 '${f.name}'을(를) 추가했습니다. 다음 수집부터 매칭합니다.`);
  }
  await sql()`
    update brands set name = ${f.name}, name_en = ${f.name_en}, aliases = ${f.aliases}, variants = ${f.variants},
      products = ${products}, domains = ${f.domains}, updated_at = now()
    where id = ${id}`;
  await audit(by, me!.is_own ? "brand.update" : "competitor.update", { id, name: f.name });
  back(me!.is_own ? "/settings/brand" : "/settings/competitors", "저장했습니다. 다음 수집부터 적용됩니다.");
}

export async function setTracked(form: FormData) {
  await requirePerm("competitors.edit");
  const id = Number(form.get("id"));
  const tracked = form.get("tracked") === "1";
  const by = await currentUser();
  await sql()`update brands set tracked = ${tracked}, updated_at = now() where id = ${id} and not is_own`;
  await audit(by, "competitor.track", { id, tracked });
  back("/settings/competitors", tracked ? "추적을 켰습니다." : "추적을 껐습니다. 다음 수집부터 매칭하지 않습니다.");
}

export async function deleteCompetitor(form: FormData) {
  await requirePerm("competitors.delete");
  const id = Number(form.get("id"));
  const by = await currentUser();
  const [b] = await sql()`delete from brands where id = ${id} and not is_own returning name`;
  if (b) await audit(by, "competitor.delete", { id, name: b.name });
  back("/settings/competitors", b ? `'${b.name}'을(를) 삭제했습니다.` : "삭제할 수 없습니다.");
}

/** Matching test on the brand screen: what would the analyzer recognize in this text? */
export async function testMatch(text: string) {
  const hits = match(String(text ?? "").slice(0, 5000), await allBrands());
  return hits;
}
