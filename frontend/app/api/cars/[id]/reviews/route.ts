import { NextResponse } from "next/server";
import { cars, listReviewsForCar } from "@/lib/cars";
import { catalogCar } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  try {
    const stored = await catalogCar(params.id);
    if (stored) {
      return NextResponse.json({ reviews: stored.reviews });
    }
  } catch {
    // Fall through to the built-in catalog.
  }
  const car = cars.find((item) => item.id === params.id);
  if (!car) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ reviews: listReviewsForCar(params.id) });
}
