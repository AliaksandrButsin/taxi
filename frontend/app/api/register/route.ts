import { NextResponse } from "next/server";
import { portalJson, requireViewer } from "@/lib/server/http";
import { completeRegistration } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireViewer(request);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return NextResponse.json(await completeRegistration(viewer, body ?? {}), { status: 201 });
  } catch (error) {
    return portalJson(error, "Не удалось завершить регистрацию");
  }
}
