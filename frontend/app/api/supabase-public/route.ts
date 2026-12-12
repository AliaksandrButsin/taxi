import { NextResponse } from "next/server";
import { supabasePublicConfig } from "@/lib/supabase-public";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { configured: supabasePublicConfig() !== null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
