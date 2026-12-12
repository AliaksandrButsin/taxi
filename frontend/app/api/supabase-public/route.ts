import { NextResponse } from "next/server";
import { isAuthConfigured } from "@/lib/server/supabase-env";

export const dynamic = "force-dynamic";

export function GET() {
  const configured = isAuthConfigured();
  return NextResponse.json({ configured }, { headers: { "Cache-Control": "no-store" } });
}
