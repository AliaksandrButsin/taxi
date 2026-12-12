import { NextResponse } from "next/server";
import { getCarDetail } from "@/lib/cars";
import { catalogCar } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  try {
    const stored = await catalogCar(params.id);
    if (stored) {
      return NextResponse.json(stored);
    }
  } catch {
    // The built-in catalog still opens when the database is unavailable.
  }
  const car = getCarDetail(params.id);
  if (!car) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json(car);
}
