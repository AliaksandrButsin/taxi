import { IncomingMessage, ServerResponse } from "http";
import { prisma } from "./cars-http";
import { registrationKey } from "./registration-recognition";

const REVIEWER = "Пассажир по QR";
const MAX_TEXT = 2000;

export class ReviewError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type PublicReview = {
  id: string;
  rating: number;
  text: string;
  reviewer: string;
  createdAt: string;
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function toReview(review: {
  id: string;
  rating: number;
  text: string;
  reviewer: string;
  createdAt: Date;
}): PublicReview {
  return {
    id: review.id,
    rating: review.rating,
    text: review.text,
    reviewer: review.reviewer,
    createdAt: review.createdAt.toISOString(),
  };
}

async function carByPlate(raw: string) {
  const registrationNumber = registrationKey(raw);
  if (!registrationNumber) {
    return null;
  }
  return prisma.car.findUnique({
    where: { registrationNumber },
    include: { reviews: { orderBy: { createdAt: "desc" } } },
  });
}

export async function publicCarReviews(raw: string) {
  const car = await carByPlate(raw);
  if (!car || !car.registrationNumber) {
    return null;
  }
  return {
    registrationNumber: car.registrationNumber,
    make: car.make,
    model: car.model,
    year: car.year,
    reviews: car.reviews.map(toReview),
  };
}

export async function leavePublicReview(body: Record<string, unknown>) {
  const registrationNumber = registrationKey(
    typeof body.registrationNumber === "string" ? body.registrationNumber : "",
  );
  const car = registrationNumber
    ? await prisma.car.findUnique({ where: { registrationNumber } })
    : null;
  if (!car) {
    throw new ReviewError("Автомобиль с таким регистрационным номером не найден", 404);
  }
  const rating = body.rating;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ReviewError("Оценка должна быть от 1 до 5", 400);
  }
  const text = typeof body.text === "string" ? body.text.trim().replace(/\s+/g, " ") : "";
  if (text.length === 0) {
    throw new ReviewError("Напишите комментарий", 400);
  }
  if (text.length > MAX_TEXT) {
    throw new ReviewError("Комментарий слишком длинный", 400);
  }
  const review = await prisma.review.create({
    data: {
      carId: car.id,
      qrId: registrationNumber,
      rating,
      text,
      reviewer: REVIEWER,
    },
  });
  return toReview(review);
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 20_000) {
        reject(new ReviewError("Слишком большой запрос", 413));
        req.resume();
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > 20_000) {
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new ReviewError("Некорректные данные", 400));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new ReviewError("Некорректные данные", 400));
      }
    });
    req.on("error", () => reject(new ReviewError("Не удалось прочитать запрос", 400)));
  });
}

export async function dispatchReviews(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<void> {
  if (pathname === "/api/reviews" && req.method === "POST") {
    const created = await leavePublicReview(await readJson(req));
    sendJson(res, 201, created);
    return;
  }
  const match = /^\/api\/reviews\/([^/]+)$/.exec(pathname);
  if (match && req.method === "GET") {
    const car = await publicCarReviews(decodeURIComponent(match[1]));
    if (!car) {
      sendJson(res, 404, { error: "Автомобиль с таким регистрационным номером не найден" });
      return;
    }
    sendJson(res, 200, car);
    return;
  }
  req.resume();
  sendJson(res, 405, { error: "Метод не поддерживается" });
}
