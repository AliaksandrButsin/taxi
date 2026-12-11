export const REVIEW_ORIGIN = "http://localhost:3000";

export function reviewPageUrl(registrationNumber: string): string {
  return `${REVIEW_ORIGIN}/review/${encodeURIComponent(registrationNumber)}`;
}

const API_BASE = (
  process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000"
).replace(/\/$/, "");

export type PublicReview = {
  id: string;
  rating: number;
  text: string;
  reviewer: string;
  createdAt: string;
};

export type ReviewCar = {
  registrationNumber: string;
  make: string;
  model: string;
  year: number;
  reviews: PublicReview[];
};

async function read<T>(response: Response, fallback: string): Promise<T> {
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? fallback);
  }
  if (!payload) {
    throw new Error(fallback);
  }
  return payload;
}

export async function getReviewCar(registrationNumber: string): Promise<ReviewCar> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/api/reviews/${encodeURIComponent(registrationNumber)}`,
    );
  } catch {
    throw new Error("Не удалось связаться с сервером автомобилей");
  }
  return read(response, "Не удалось открыть отзывы");
}

export async function leaveReview(
  registrationNumber: string,
  rating: number,
  text: string,
): Promise<PublicReview> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationNumber, rating, text }),
    });
  } catch {
    throw new Error("Не удалось связаться с сервером автомобилей");
  }
  return read(response, "Не удалось сохранить отзыв");
}
