import { headers } from "next/headers";

/** Name of the signed-in user from the Basic auth header ("local" when auth is off). */
export async function currentUser(): Promise<string> {
  const h = (await headers()).get("authorization") ?? "";
  if (!h.startsWith("Basic ")) return "local";
  return atob(h.slice(6)).split(":")[0] || "local";
}
