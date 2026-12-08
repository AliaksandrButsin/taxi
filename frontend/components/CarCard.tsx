"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CarQr from "@/components/CarQr";
import RequestButton from "@/components/RequestButton";
import { getCar, getCarReviews } from "@/lib/catalog-api";
import { PHOTO_ANGLES, type CarDetail, type Review } from "@/lib/cars";

type LoadState = "loading" | "ready" | "missing" | "error";

export default function CarCard({ id }: { id: string }) {
  const [car, setCar] = useState<CarDetail | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");

  useEffect(() => {
    let cancelled = false;
    getCar(id)
      .then((car) => {
        if (cancelled) {
          return null;
        }
        if (!car) {
          setStatus("missing");
          return null;
        }
        return getCarReviews(id).then((reviews) => {
          if (cancelled) {
            return;
          }
          setCar(car);
          setReviews(reviews);
          setStatus("ready");
        });
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const shownCar = status === "ready" ? car : null;

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <Link href="/catalog" className="text-sm text-amber-800 hover:underline">
        Назад в каталог
      </Link>
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-stone-500">
        Карточка из /api/cars
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">
        {shownCar ? `${shownCar.make} ${shownCar.model}` : "Автомобиль"}
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-stone-600">
        {status === "loading"
          ? "Загрузка карточки и отзывов…"
          : status === "error"
            ? "Не удалось прочитать /api/cars."
            : status === "missing"
              ? "Такого автомобиля в каталоге нет. Макет карточки всё равно показывает, какие блоки здесь будут."
              : "Данные карточки и отзывы читаются отдельными запросами. Заявка пока не уходит на сервер, контакты владельца скрыты."}
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Четыре ракурса</h2>
        <p className="mt-1 text-sm text-stone-600">
          Фото генерируются в одном стиле и на одном фоне.
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {(shownCar?.photos ?? PHOTO_ANGLES.map((angle) => ({ angle, url: null }))).map((photo) => (
            <li
              key={photo.angle}
              className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-200"
            >
              {photo.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.url} alt={photo.angle} className="h-36 w-full object-cover" />
              ) : (
                <div className="h-36" />
              )}
              <p className="bg-white px-3 py-2 text-sm text-stone-700">{photo.angle}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8 grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-lg font-semibold">Техпаспорт</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Марка</dt>
              <dd>{shownCar?.make ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Модель</dt>
              <dd>{shownCar?.model ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Год</dt>
              <dd>{shownCar?.year ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">VIN</dt>
              <dd className="text-right">{shownCar?.vin ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Владелец</dt>
              <dd>{shownCar?.ownerName ?? "—"}</dd>
            </div>
          </dl>
        </article>

        <article className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-lg font-semibold">Класс и сертификат</h2>
          <p className="mt-3 text-sm">
            Класс: {shownCar?.carClass ?? "будет присвоен после осмотра"}
          </p>
          <p className="mt-2 text-sm text-stone-600">
            {shownCar?.certificate ??
              "Сертификат появится после осмотра на техстанции."}
          </p>
          {shownCar?.vehicleUse ? (
            <p className="mt-2 text-sm">{shownCar.vehicleUse}</p>
          ) : null}
          {shownCar?.registrationNumber ? (
            <CarQr registrationNumber={shownCar.registrationNumber} />
          ) : (
            <p className="mt-3 text-sm text-stone-500">
              QR появится, когда будет регистрационный номер.
            </p>
          )}
          <RequestButton />
        </article>
      </section>

      <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Отзывы этого авто</h2>
        {status !== "loading" && reviews.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {reviews.map((review) => (
              <li key={review.id} className="text-sm">
                <p className="font-medium">
                  {review.reviewer} · {review.rating}/5
                </p>
                <p className="text-stone-600">{review.text}</p>
              </li>
            ))}
          </ul>
        ) : status === "loading" ? null : (
          <p className="mt-3 text-sm text-stone-600">
            Отзывов пока нет. Пассажир оставляет их без регистрации, сканируя QR
            этой машины.
          </p>
        )}
      </section>
    </main>
  );
}
