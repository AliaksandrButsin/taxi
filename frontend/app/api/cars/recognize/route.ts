import { NextResponse } from "next/server";
import { filesFrom, mediaTypeOf } from "@/lib/server/images";
import { portalJson, requireViewer } from "@/lib/server/http";
import { PortalError } from "@/lib/server/errors";
import { rateLimit } from "@/lib/server/limit";
import { recognizeRegistration } from "@/lib/server/xai";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireViewer(request);
    rateLimit(`recognize:${viewer.id}`, 8, 10 * 60 * 1000);
    const form = await request.formData();
    const front = await filesFrom(form, "registrationFront");
    const back = await filesFrom(form, "registrationBack");
    const frontType = front[0] ? mediaTypeOf(front[0]) : null;
    const backType = back[0] ? mediaTypeOf(back[0]) : null;
    if (!front[0] || !back[0] || !frontType || !backType) {
      throw new PortalError("Нужны обе стороны техпаспорта", 400);
    }
    return NextResponse.json(
      await recognizeRegistration(
        { bytes: front[0], mediaType: frontType },
        { bytes: back[0], mediaType: backType },
      ),
    );
  } catch (error) {
    return portalJson(error, "Не удалось распознать техпаспорт");
  }
}
