import { NextResponse, type NextRequest } from "next/server";
import { estimate, type Scope } from "@/lib/runs";

export async function GET(req: NextRequest) {
  const scope = (req.nextUrl.searchParams.get("scope") ?? "core") as Scope;
  const ids = (req.nextUrl.searchParams.get("prompt_ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  return NextResponse.json(await estimate(scope, ids));
}
