import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    { error: "Распознавание техпаспорта требует XAI_API_KEY." },
    { status: 503 },
  );
}
