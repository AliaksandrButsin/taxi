import { NextResponse } from "next/server";
import { supabasePublicConfig } from "@/lib/supabase-public";

export const dynamic = "force-dynamic";

export function GET() {
  const config = supabasePublicConfig();
  if (!config) {
    return NextResponse.json(
      { configured: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    { configured: true, url: config.url, anonKey: config.anonKey },
    { headers: { "Cache-Control": "no-store" } },
  );
}
