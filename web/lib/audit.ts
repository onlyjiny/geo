import { sql } from "./db";

export async function audit(actor: string, action: string, detail: object) {
  await sql()`insert into audit_log (actor, action, detail) values (${actor}, ${action}, ${sql().json(detail as never)})`;
}

/** Split a textarea/tag field ("a, b\nc") into unique trimmed values. */
export function list(v: FormDataEntryValue | null): string[] {
  return [...new Set(String(v ?? "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean))];
}

/** Normalize domains: strip scheme, www and path. */
export function domains(v: FormDataEntryValue | null): string[] {
  return [...new Set(list(v).map((d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]).filter(Boolean))];
}
