import { NextResponse } from "next/server";
import { readImage } from "@/lib/server/images";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const image = await readImage(params.id).catch(() => null);
  if (!image || image.bytes.length === 0) {
    return NextResponse.json({ error: "Фото не найдено" }, { status: 404 });
  }
  return new NextResponse(Buffer.from(image.bytes), {
    headers: {
      "Content-Type": image.contentType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
