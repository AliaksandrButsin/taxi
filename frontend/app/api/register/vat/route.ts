import { NextResponse } from "next/server";
import { portalJson } from "@/lib/server/http";
import { clientKey, rateLimit } from "@/lib/server/limit";
import { previewVat } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    rateLimit(`vat:${clientKey(request)}`, 8, 10 * 60 * 1000);
    const body = (await request.json().catch(() => null)) as { nip?: unknown } | null;
    return NextResponse.json(await previewVat(typeof body?.nip === "string" ? body.nip : ""));
  } catch (error) {
    return portalJson(error, "Не удалось подтянуть данные компании");
  }
}
