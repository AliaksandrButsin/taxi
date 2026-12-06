"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { carClasses, type CarClass, type CatalogCar } from "@/lib/cars";

type LoadState = "loading" | "ready" | "error";

export default function CatalogBrowser() {
  const [cars, setCars] = useState<CatalogCar[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [query, setQuery] = useState("");
  const [carClass, setCarClass] = useState<CarClass | "все">("все");
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/cars")
      .then((response) => {
        if (!response.ok) {
          throw new Error("catalog request failed");
        }
        return response.json() as Promise<{ cars: CatalogCar[] }>;
      })
      .then((payload) => {
        if (!cancelled) {
          setCars(payload.cars);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return cars.filter((car) => {
      const matchesClass = carClass === "все" || car.carClass === carClass;
      const haystack = `${car.make} ${car.model} ${car.year}`.toLowerCase();
      return matchesClass && haystack.includes(normalized);
    });
  }, [cars, query, carClass]);

  function toggle(id: string) {
    setSelected((current) => {
      if (current.includes(id)) {
        return current.filter((item) => item !== id);
      }
      if (current.length >= 5) {
        return current;
      }
      return [...current, id];
    });
  }

  const compared = cars.filter((car) => selected.includes(car.id));
  const compareReady = compared.length >= 2 && compared.length <= 5;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Марка или модель"
          className="w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm outline-none ring-amber-700 focus:ring-2"
          aria-label="Поиск автомобиля"
        />
        <div className="flex flex-wrap gap-2">
          {(["все", ...carClasses] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCarClass(item)}
              className={`rounded-full px-3 py-2 text-sm ${
                carClass === item
                  ? "bg-stone-900 text-white"
                  : "border border-stone-300 bg-white"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {status === "loading" ? (
        <p className="text-sm text-stone-600">Загрузка каталога…</p>
      ) : null}
      {status === "error" ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-600">
          Не удалось получить автомобили с /api/cars.
        </p>
      ) : null}
      {status === "ready" && visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-600">
          По этому запросу машин нет.
        </p>
      ) : null}
      {status === "ready" && visible.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {visible.map((car) => {
            const checked = selected.includes(car.id);
            return (
              <li
                key={car.id}
                className="rounded-2xl border border-stone-200 bg-white p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold">
                      {car.make} {car.model}
                    </h2>
                    <p className="mt-1 text-sm text-stone-600">
                      {car.year} · класс {car.carClass ?? "ожидает осмотр"}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-stone-600">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(car.id)}
                    />
                    сравнить
                  </label>
                </div>
                <p className="mt-3 text-sm text-stone-700">{car.certificate}</p>
                <p className="mt-1 text-sm text-stone-500">
                  Отзывов: {car.reviewCount}
                </p>
                <Link
                  href={`/catalog/${car.id}`}
                  className="mt-4 inline-block text-sm font-medium text-amber-800 hover:underline"
                >
                  Открыть карточку
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}

      <section className="rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Сравнение</h2>
        <p className="mt-1 text-sm text-stone-600">
          Можно выбрать от 2 до 5 автомобилей. Сейчас выбрано: {compared.length}.
        </p>
        {compareReady ? (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {compared.map((car) => (
              <li key={car.id} className="rounded-xl bg-stone-50 p-3 text-sm">
                <p className="font-medium">
                  {car.make} {car.model}
                </p>
                <p className="text-stone-600">
                  {car.year}, {car.carClass ?? "без класса"}, отзывов{" "}
                  {car.reviewCount}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-stone-500">
            Отметьте машины в списке, чтобы поставить их рядом.
          </p>
        )}
      </section>
    </div>
  );
}
