"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { createCar } from "@/lib/cars-api";
import { supabase } from "@/lib/supabase";

const MAX_BYTES = 5 * 1024 * 1024;

export default function AddCarForm() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [registration, setRegistration] = useState<File | null>(null);
  const [passport, setPassport] = useState<File | null>(null);
  const [carPhoto, setCarPhoto] = useState<File | null>(null);
  const [rodoAccepted, setRodoAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let ignore = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!ignore) {
        setSignedIn(Boolean(data.session));
        setReady(true);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
      setReady(true);
    });
    return () => {
      ignore = true;
      data.subscription.unsubscribe();
    };
  }, []);

  function tooLarge(file: File | null): boolean {
    return file !== null && file.size > MAX_BYTES;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!registration || !passport) {
      setError("Нужны фото техпаспорта и паспорта владельца");
      return;
    }
    if (tooLarge(registration) || tooLarge(passport) || tooLarge(carPhoto)) {
      setError("Каждое фото должно быть не больше 5 МБ");
      return;
    }
    if (!rodoAccepted) {
      setError("Нужно согласие на хранение данных по RODO");
      return;
    }
    setPending(true);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setPending(false);
      setSignedIn(false);
      setError("Войдите, чтобы добавить автомобиль");
      return;
    }
    const body = new FormData();
    body.append("registrationCertificate", registration);
    body.append("ownerPassport", passport);
    if (carPhoto) {
      body.append("carPhoto", carPhoto);
    }
    body.append("rodoAccepted", "true");
    try {
      const car = await createCar(token, body);
      router.push(`/catalog?added=${encodeURIComponent(car.id)}`);
      router.refresh();
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Не удалось сохранить автомобиль",
      );
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Добавить авто</h1>
      <p className="mt-2 text-sm leading-6 text-stone-600">
        Загрузите фото техпаспорта и паспорта владельца. Распознавание ещё не
        подключено: файлы сохраняются как есть.
      </p>
      {!ready ? (
        <p className="mt-8 text-sm text-stone-500">Проверяем вход…</p>
      ) : !signedIn ? (
        <p className="mt-8 text-sm text-stone-600">
          <Link href="/login" className="text-amber-800 hover:underline">
            Войдите
          </Link>
          , чтобы добавить автомобиль.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <label className="block text-sm">
            Фото техпаспорта
            <input
              type="file"
              required
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setRegistration(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm"
            />
          </label>
          <label className="block text-sm">
            Фото паспорта владельца
            <input
              type="file"
              required
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setPassport(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm"
            />
          </label>
          <label className="block text-sm">
            Фото автомобиля
            <span className="text-stone-500"> — необязательно</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setCarPhoto(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm"
            />
          </label>
          <label className="flex items-start gap-3 text-sm leading-6">
            <input
              type="checkbox"
              required
              checked={rodoAccepted}
              onChange={(event) => setRodoAccepted(event.target.checked)}
              className="mt-1"
            />
            <span>Согласен на хранение этих данных по польскому RODO/GDPR.</span>
          </label>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <button
            type="submit"
            disabled={pending}
            className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            {pending ? "Сохраняем…" : "Добавить авто"}
          </button>
        </form>
      )}
    </main>
  );
}
