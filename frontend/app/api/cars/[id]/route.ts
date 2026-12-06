import { NextResponse } from "next/server";
import { getCarDetail } from "@/lib/cars";

export function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const car = getCarDetail(params.id);
  if (!car) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json(car);
}
