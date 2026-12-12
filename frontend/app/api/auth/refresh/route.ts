import { NextResponse } from "next/server";
import { PortalError } from "@/lib/server/errors";
import { clientSession, refreshGrant } from "@/lib/server/supabase-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { refresh_token?: unknown } | null;
  const refreshToken = typeof body?.refresh_token === "string" ? body.refresh_token : "";
  if (!refreshToken) {
    return NextResponse.json({ error: "Войдите снова." }, { status: 401 });
  }
  try {
    const session = clientSession(await refreshGrant(refreshToken));
    return NextResponse.json({ session }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PortalError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Войдите снова." }, { status: 401 });
  }
}
