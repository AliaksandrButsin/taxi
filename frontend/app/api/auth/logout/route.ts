import { NextResponse } from "next/server";
import { isJwt } from "@/lib/auth-session";
import { logoutGrant } from "@/lib/server/supabase-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (isJwt(token)) {
    await logoutGrant(token);
  }
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
