import { NextResponse } from "next/server";
import { portalJson, requireViewer } from "@/lib/server/http";
import { changeMember, removeMember } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

type Context = { params: { profileId: string; memberId: string } };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const viewer = await requireViewer(request);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return NextResponse.json(await changeMember(viewer, params.profileId, params.memberId, body ?? {}));
  } catch (error) {
    return portalJson(error, "Не удалось сохранить права");
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const viewer = await requireViewer(request);
    return NextResponse.json(await removeMember(viewer, params.profileId, params.memberId));
  } catch (error) {
    return portalJson(error, "Не удалось удалить сотрудника");
  }
}