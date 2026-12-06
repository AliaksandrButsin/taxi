import { NextResponse } from "next/server";
import { cars, listInspectionsForCar } from "@/lib/cars";

export function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const car = cars.find((item) => item.id === params.id);
  if (!car) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ inspections: listInspectionsForCar(params.id) });
}
