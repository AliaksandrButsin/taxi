import type { CarDetail, CatalogCar, Review } from "@/lib/cars";

// Same cars API that writes uploads into Supabase.
const CATALOG_API_BASE = (
  process.env.NEXT_PUBLIC_CATALOG_API_BASE ??
  process.env.NEXT_PUBLIC_CARS_API_BASE ??
  "http://127.0.0.1:4000"
).replace(/\/$/, "");

function catalogUrl(path: string): string {
  return `${CATALOG_API_BASE}${path}`;
}

export async function getCatalogCars(): Promise<CatalogCar[]> {
  const response = await fetch(catalogUrl("/api/cars"));
  if (!response.ok) {
    throw new Error("catalog request failed");
  }
  const payload = (await response.json()) as { cars: CatalogCar[] };
  return payload.cars;
}

export async function getCar(id: string): Promise<CarDetail | null> {
  const response = await fetch(
    catalogUrl(`/api/cars/${encodeURIComponent(id)}`),
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error("car request failed");
  }
  return (await response.json()) as CarDetail;
}

export async function getCarReviews(id: string): Promise<Review[]> {
  const response = await fetch(
    catalogUrl(`/api/cars/${encodeURIComponent(id)}/reviews`),
  );
  if (!response.ok) {
    throw new Error("reviews request failed");
  }
  const payload = (await response.json()) as { reviews: Review[] };
  return payload.reviews;
}
