import { NextResponse } from "next/server";
import { viewerFrom } from "@/lib/server/auth";
import { readOwnedImage } from "@/lib/server/images";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const viewer = await viewerFrom(request);
  if (!viewer) {
    return NextResponse.json({ error: "Войдите, чтобы открыть фото" }, { status: 401 });
  }
  const image = await readOwnedImage(viewer.id, params.id).catch(() => null);
  if (!image || image.bytes.length === 0) {
    return NextResponse.json({ error: "Фото не найдено" }, { status: 404 });
  }
  return new NextResponse(Buffer.from(image.bytes), {
    headers: {
      "Content-Type": image.contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
