/** Roles and what each may change. Everyone signed in may view every screen (except 사용자 관리). */
export type Role = "admin" | "operator" | "viewer";

export const ROLES: { value: Role; label: string; desc: string }[] = [
  { value: "admin", label: "슈퍼 어드민", desc: "모든 메뉴 보기·수정, 사용자 관리" },
  { value: "operator", label: "수집 실행자", desc: "수집 실행·취소, 프롬프트 관리, 브랜드·경쟁사 편집" },
  { value: "viewer", label: "일반 사용자", desc: "모든 화면 보기만 가능" },
];

export const roleLabel = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

export type Perm =
  | "runs.execute"       // start / cancel collections
  | "prompts.edit"       // create, edit, (de)activate, delete prompts
  | "brand.edit"         // own brand entity: aliases, variants, products, domains
  | "competitors.edit"   // add / edit competitors, tracking on/off
  | "competitors.delete"
  | "engines.edit"       // engines, models, samples (drives cost)
  | "schedule.edit"      // schedules, samples, concurrency, retries
  | "system.edit"        // API keys, collection mode, monthly budget
  | "users.manage";

const OPERATOR: Perm[] = ["runs.execute", "prompts.edit", "brand.edit", "competitors.edit"];

export function can(role: string | null | undefined, perm: Perm): boolean {
  if (role === "admin") return true;
  if (role === "operator") return OPERATOR.includes(perm);
  return false;
}
