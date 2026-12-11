"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { getReviewCar, leaveReview, type PublicReview, type ReviewCar } from "@/lib/reviews-api";
import { Button } from "@/components/ui/Button";

export default function ReviewForm({ registrationNumber }: { registrationNumber: string }) {
  const [car, setCar] = useState<ReviewCar | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [thanks, setThanks] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getReviewCar(registrationNumber)
      .then((loaded) => {
        if (!cancelled) {
          setCar(loaded);
          setStatus("ready");
        }
      })
      .catch((loadError: unknown) => {
        if (cancelled) {
          return;
        }
        const message = loadError instanceof Error ? loadError.message : "";
        setStatus(message.includes("не найден") ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [registrationNumber]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const review = await leaveReview(registrationNumber, rating, text);
      setCar((current) =>
        current ? { ...current, reviews: [review, ...current.reviews] } : current,
      );
      setText("");
      setThanks(true);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Не удалось сохранить отзыв");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <p className="text-sm text-muted">Отзыв без регистрации</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">
        {car ? `${car.make} ${car.model}` : "Автомобиль"}
      </h1>
      <p className="mt-2 text-sm text-muted">Номер {registrationNumber}</p>
      {car ? (
        <dl className="mt-4 space-y-1 text-sm text-muted">
          <div>Марка: {car.make}</div>
          <div>Модель: {car.model}</div>
          <div>Год: {car.year > 0 ? car.year : "не указан"}</div>
        </dl>
      ) : null}
      {status === "loading" ? <p className="mt-8 text-sm text-muted">Загрузка…</p> : null}
      {status === "missing" ? (
        <p className="mt-8 text-sm text-muted">
          Автомобиля с таким регистрационным номером нет.
        </p>
      ) : null}
      {status === "error" ? (
        <p className="mt-8 text-sm text-red-700">Не удалось открыть страницу отзыва.</p>
      ) : null}
      {thanks ? (
        <p className="mt-6 rounded-card bg-success-bg px-4 py-3 text-sm text-success-text">
          Спасибо за отзыв
        </p>
      ) : null}
      {status === "ready" && car ? (
        <>
          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <fieldset>
              <legend className="text-sm font-medium">Оценка</legend>
              <div className="mt-2 flex gap-2">
                {[1, 2, 3, 4, 5].map((value) => (
                  <label
                    key={value}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border text-sm ${
                      rating === value
                        ? "border-ink bg-accent text-ink"
                        : "border-line bg-surface"
                    }`}
                  >
                    <input
                      type="radio"
                      name="rating"
                      value={value}
                      checked={rating === value}
                      onChange={() => setRating(value)}
                      className="sr-only"
                    />
                    {value}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block text-sm">
              Комментарий
              <textarea
                required
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={4}
                className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none ring-accent focus:ring-2"
              />
            </label>
            {error ? <p className="text-sm text-red-700">{error}</p> : null}
            <Button type="submit" disabled={pending}>
              {pending ? "Отправляем…" : "Оставить отзыв"}
            </Button>
          </form>
          <ReviewList reviews={car.reviews} />
        </>
      ) : null}
      <p className="mt-8 text-sm">
        <Link href="/catalog" className="font-medium text-ink underline decoration-accent decoration-2 underline-offset-4">
          В каталог
        </Link>
      </p>
    </main>
  );
}

function ReviewList({ reviews }: { reviews: PublicReview[] }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Отзывы</h2>
      {reviews.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Отзывов пока нет.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {reviews.map((review) => (
            <li key={review.id} className="text-sm">
              <p className="font-medium">
                {review.reviewer} · {review.rating}/5
              </p>
              <p className="text-muted">{review.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
