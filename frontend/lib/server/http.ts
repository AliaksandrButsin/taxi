import { NextResponse } from "next/server";
import { viewerFrom, type Viewer } from "@/lib/server/auth";
import { PortalError } from "@/lib/server/portal";

export function portalJson(error: unknown, fallback: string) {
  if (error instanceof PortalError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function requireViewer(request: Request): Promise<Viewer> {
  const viewer = await viewerFrom(request);
  if (!viewer) {
    throw new PortalError("Войдите, чтобы открыть личный офис", 401);
  }
  return viewer;
}
