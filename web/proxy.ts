import "@/lib/env";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, userForToken } from "@/lib/auth";

// Sign-in gate: every page and API needs a valid session (see lib/auth.ts).
// Users must change a temporary password before doing anything else.
const PUBLIC = ["/login"];
const PASSWORD = "/account/password";

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.includes(pathname)) return NextResponse.next();

  const user = await userForToken(req.cookies.get(SESSION_COOKIE)?.value);
  const api = pathname.startsWith("/api/");
  if (!user) {
    if (api) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    const res = NextResponse.redirect(url);
    if (req.cookies.has(SESSION_COOKIE)) res.cookies.delete(SESSION_COOKIE); // expired or revoked
    return res;
  }
  if (user.must_change && pathname !== PASSWORD) {
    if (api) return NextResponse.json({ error: "비밀번호를 먼저 변경하세요." }, { status: 403 });
    return NextResponse.redirect(new URL(PASSWORD, req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
