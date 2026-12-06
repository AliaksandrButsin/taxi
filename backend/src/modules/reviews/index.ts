import { getCarByQr, type CarId, type QrId } from "../cars";

/** Shown on the review. Not a user id — passengers are not accounts. */
export const QR_REVIEWER_LABEL = "Пассажир по QR" as const;

export interface Review {
  readonly id: string;
  readonly carId: CarId;
  readonly qrId: QrId;
  readonly rating: number;
  readonly text: string;
  readonly reviewer: typeof QR_REVIEWER_LABEL;
  readonly createdAt: string;
}

export interface LeaveReviewInput {
  qrId: QrId;
  rating: number;
  text: string;
}

export const reviewRoutes = {
  "POST /reviews": "leaveReviewByQr",
  "GET /cars/:carId/reviews": "listReviewsForCar",
} as const;

const reviews = new Map<string, Review>();
const reviewsByCar = new Map<CarId, string[]>();

let sequence = 0;

function nextId(): string {
  sequence += 1;
  return `rev_${sequence.toString(36)}`;
}

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${field} is required`);
  }
  return trimmed;
}

export function leaveReviewByQr(input: LeaveReviewInput): Review {
  const qrId = requiredText(input.qrId, "qrId");
  const car = getCarByQr(qrId);
  if (!car) {
    throw new Error("Review QR does not match a car");
  }
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new Error("rating must be an integer from 1 to 5");
  }
  const review: Review = {
    id: nextId(),
    carId: car.id,
    qrId,
    rating: input.rating,
    text: requiredText(input.text, "text"),
    reviewer: QR_REVIEWER_LABEL,
    createdAt: new Date().toISOString(),
  };
  reviews.set(review.id, review);
  const existing = reviewsByCar.get(car.id) ?? [];
  existing.push(review.id);
  reviewsByCar.set(car.id, existing);
  return review;
}

export function listReviewsForCar(carId: CarId): readonly Review[] {
  const ids = reviewsByCar.get(carId) ?? [];
  return ids.map((id) => reviews.get(id)).filter((review): review is Review => review !== undefined);
}
