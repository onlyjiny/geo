import "@/lib/env";
import { NextResponse, type NextRequest } from "next/server";

// Demo login: HTTP Basic auth with ADMIN_USERS="name:password,name2:password2".
// Unset = open (local development only).
export function proxy(req: NextRequest) {
  const users = (process.env.ADMIN_USERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (users.length === 0) return NextResponse.next();
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const decoded = atob(header.slice(6));
    if (users.includes(decoded)) return NextResponse.next();
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="GEO Admin", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
