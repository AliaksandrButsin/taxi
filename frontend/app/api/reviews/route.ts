import { NextResponse } from "next/server";
import { portalJson } from "@/lib/server/http";
import { clientKey, rateLimit } from "@/lib/server/limit";
import { leaveReview } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    rateLimit(`review:${clientKey(request)}`, 6, 10 * 60 * 1000);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return NextResponse.json(await leaveReview(body ?? {}), { status: 201 });
  } catch (error) {
    return portalJson(error, "Не удалось сохранить отзыв");
  }
}
