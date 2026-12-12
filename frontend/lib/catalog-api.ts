import type { CarDetail, CatalogCar, Review } from "@/lib/cars";
import { carsApiUrl } from "@/lib/api-base";

function catalogUrl(path: string): string {
  return carsApiUrl(path);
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
