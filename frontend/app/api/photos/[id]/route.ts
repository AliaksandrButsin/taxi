import { NextResponse } from "next/server";
import { readOwnedImage } from "@/lib/server/images";
import { portalJson, requireViewer } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const viewer = await requireViewer(request);
    const image = await readOwnedImage(viewer.id, params.id);
    if (!image || image.bytes.length === 0) {
      return NextResponse.json({ error: "Фото не найдено" }, { status: 404 });
    }
    return new NextResponse(Buffer.from(image.bytes), {
      headers: {
        "Content-Type": image.contentType,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return portalJson(error, "Не удалось открыть фото");
  }
}
