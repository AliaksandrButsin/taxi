import { NextResponse } from "next/server";
import { portalJson, requireViewer } from "@/lib/server/http";
import { listWorkspaces } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const viewer = await requireViewer(request);
    return NextResponse.json(await listWorkspaces(viewer));
  } catch (error) {
    return portalJson(error, "Не удалось загрузить профили");
  }
}
