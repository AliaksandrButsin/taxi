import { NextResponse } from "next/server";
import { portalJson } from "@/lib/server/http";
import { reviewsByPlate } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { registrationNumber: string } },
) {
  try {
    const car = await reviewsByPlate(decodeURIComponent(params.registrationNumber));
    if (!car) {
      return NextResponse.json({ error: "Автомобиль с таким регистрационным номером не найден" }, { status: 404 });
    }
    return NextResponse.json(car);
  } catch (error) {
    return portalJson(error, "Не удалось открыть отзывы");
  }
}
