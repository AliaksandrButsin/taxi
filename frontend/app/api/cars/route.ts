import { NextResponse } from "next/server";
import { listCatalogCars } from "@/lib/cars";
import { requireViewer, portalJson } from "@/lib/server/http";
import { createOwnedCar, listCatalogCarsFromDb } from "@/lib/server/portal";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cars = await listCatalogCarsFromDb();
    if (cars.length > 0) {
      return NextResponse.json({ cars });
    }
  } catch {
    return NextResponse.json({ cars: listCatalogCars() });
  }
  return NextResponse.json({ cars: listCatalogCars() });
}

export async function POST(request: Request) {
  try {
    const viewer = await requireViewer(request);
    const form = await request.formData();
    return NextResponse.json(await createOwnedCar(viewer, form), { status: 201 });
  } catch (error) {
    return portalJson(error, "Не удалось сохранить автомобиль");
  }
}
