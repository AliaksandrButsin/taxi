import { NextResponse } from "next/server";
import { portalJson, requireViewer } from "@/lib/server/http";
import { inviteMember, listMembers } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { profileId: string } }) {
  try {
    const viewer = await requireViewer(request);
    return NextResponse.json(await listMembers(viewer, params.profileId));
  } catch (error) {
    return portalJson(error, "Не удалось загрузить команду");
  }
}

export async function POST(request: Request, { params }: { params: { profileId: string } }) {
  try {
    const viewer = await requireViewer(request);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return NextResponse.json(await inviteMember(viewer, params.profileId, body ?? {}), { status: 201 });
  } catch (error) {
    return portalJson(error, "Не удалось пригласить сотрудника");
  }
}
