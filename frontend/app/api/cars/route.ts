import { NextResponse } from "next/server";
import { listCatalogCars } from "@/lib/cars";

export function GET() {
  return NextResponse.json({ cars: listCatalogCars() });
}
