import { NextResponse } from "next/server";
import { filesFrom, mediaTypeOf } from "@/lib/server/images";
import { portalJson, requireViewer } from "@/lib/server/http";
import { PortalError } from "@/lib/server/errors";
import { rateLimit } from "@/lib/server/limit";
import { classifyPhotos } from "@/lib/server/xai";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireViewer(request);
    rateLimit(`classify:${viewer.id}`, 8, 10 * 60 * 1000);
    const form = await request.formData();
    const files = await filesFrom(form, "documents");
    const photos = files.flatMap((bytes) => {
      const mediaType = mediaTypeOf(bytes);
      return mediaType ? [{ bytes, mediaType }] : [];
    });
    if (photos.length === 0) {
      throw new PortalError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    const kinds = await classifyPhotos(photos);
    return NextResponse.json({ kinds, labels: kinds.map(() => ""), sideMessage: "" });
  } catch (error) {
    return portalJson(error, "Не удалось определить типы файлов");
  }
}
