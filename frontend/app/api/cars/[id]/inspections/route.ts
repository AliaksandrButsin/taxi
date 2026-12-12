import { NextResponse } from "next/server";
import { cars, listInspectionsForCar } from "@/lib/cars";
import { inspectionsForCar } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  try {
    const stored = await inspectionsForCar(params.id);
    if (stored) {
      return NextResponse.json({ inspections: stored });
    }
  } catch {
    // The built-in catalog still opens when the database is unavailable.
  }
  const car = cars.find((item) => item.id === params.id);
  if (!car) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ inspections: listInspectionsForCar(params.id) });
}
