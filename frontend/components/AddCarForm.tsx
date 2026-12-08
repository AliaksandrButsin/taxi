"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { createCar, recognizeRegistration } from "@/lib/cars-api";
import {
  ownersDiffer,
  VEHICLE_USES,
  type RegistrationDraft,
  type VehicleUse,
} from "@/lib/registration";
import { supabase } from "@/lib/supabase";

const MAX_BYTES = 5 * 1024 * 1024;

const CAR_SHOTS = [
  ["frontLeft", "Передний левый угол"],
  ["frontRight", "Передний правый угол"],
  ["rearLeft", "Задний левый угол"],
  ["rearRight", "Задний правый угол"],
  ["dashboard", "Панель и салон спереди"],
  ["rearSeats", "Задние сиденья"],
] as const;

type CarShot = (typeof CAR_SHOTS)[number][0];

const EMPTY_SHOTS: Record<CarShot, File | null> = {
  frontLeft: null,
  frontRight: null,
  rearLeft: null,
  rearRight: null,
  dashboard: null,
  rearSeats: null,
};

const inputClass =
  "mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none ring-amber-700 focus:ring-2";

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        value={value}
        placeholder="не распознано"
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </label>
  );
}

export default function AddCarForm() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [passport, setPassport] = useState<File | null>(null);
  const [carShots, setCarShots] = useState(EMPTY_SHOTS);
  const [rodoAccepted, setRodoAccepted] = useState(false);
  const [draft, setDraft] = useState<RegistrationDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"recognize" | "save" | null>(null);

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

  function updateDraft(patch: Partial<RegistrationDraft>) {
    setDraft((current) => {
      if (!current) {
        return current;
      }
      const next = { ...current, ...patch };
      return { ...next, twoOwners: ownersDiffer(next) };
    });
  }

  async function accessToken(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async function onRecognize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const shots = Object.values(carShots);
    if (!front || !back || !passport || shots.some((file) => !file)) {
      setError("Нужны документы и шесть фото автомобиля: четыре угла, панель и задние сиденья");
      return;
    }
    if ([front, back, passport, ...shots].some((file) => tooLarge(file))) {
      setError("Каждое фото должно быть не больше 5 МБ");
      return;
    }
    if (!rodoAccepted) {
      setError("Нужно согласие на хранение данных по RODO");
      return;
    }
    const token = await accessToken();
    if (!token) {
      setSignedIn(false);
      setError("Войдите, чтобы добавить автомобиль");
      return;
    }
    const body = new FormData();
    body.append("registrationFront", front);
    body.append("registrationBack", back);
    body.append("rodoAccepted", "true");
    setPending("recognize");
    try {
      setDraft(await recognizeRegistration(token, body));
    } catch (recognizeError) {
      setError(
        recognizeError instanceof Error
          ? recognizeError.message
          : "Не удалось распознать техпаспорт",
      );
    } finally {
      setPending(null);
    }
  }

  async function onConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const shots = Object.values(carShots);
    if (!draft || !front || !back || !passport || shots.some((file) => !file)) {
      setError("Нужны документы и шесть фото автомобиля: четыре угла, панель и задние сиденья");
      return;
    }
    const token = await accessToken();
    if (!token) {
      setSignedIn(false);
      setError("Войдите, чтобы добавить автомобиль");
      return;
    }
    const body = new FormData();
    body.append("registrationFront", front);
    body.append("registrationBack", back);
    body.append("ownerPassport", passport);
    for (const [name, file] of Object.entries(carShots)) {
      if (file) {
        body.append(name, file);
      }
    }
    body.append("rodoAccepted", "true");
    body.append("confirmed", "true");
    const fields: Array<[string, string]> = [
      ["year", draft.year],
      ["ownerName", draft.ownerName],
      ["pesel", draft.pesel],
      ["postalCode", draft.postalCode],
      ["city", draft.city],
      ["street", draft.street],
      ["building", draft.building],
      ["secondOwnerName", draft.secondOwnerName],
      ["secondPesel", draft.secondPesel],
      ["secondPostalCode", draft.secondPostalCode],
      ["secondCity", draft.secondCity],
      ["secondStreet", draft.secondStreet],
      ["secondBuilding", draft.secondBuilding],
      ["registrationNumber", draft.registrationNumber],
      ["make", draft.make],
      ["vehicleType", draft.vehicleType],
      ["model", draft.model],
      ["vin", draft.vin],
      ["vehicleUse", draft.vehicleUse],
    ];
    for (const [name, value] of fields) {
      body.append(name, value);
    }
    setPending("save");
    try {
      const car = await createCar(token, body);
      const photos = !car.photoWarning
        ? ""
        : car.photoWarning.includes("не удалось сохранить")
          ? "&photos=missing"
          : "&photos=plain";
      router.push(`/catalog?added=${encodeURIComponent(car.id)}${photos}`);
      router.refresh();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Не удалось сохранить автомобиль",
      );
      setPending(null);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Добавить авто</h1>
      <p className="mt-2 text-sm leading-6 text-stone-600">
        Загрузите лицевую и оборотную стороны польского техпаспорта. Данные
        появятся для проверки и попадут в базу только после вашего
        подтверждения.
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
      ) : draft ? (
        <form onSubmit={onConfirm} className="mt-8 space-y-4">
          <p
            className={`rounded-2xl border px-4 py-3 text-sm ${
              draft.twoOwners
                ? "border-amber-200 bg-amber-50 text-amber-950"
                : "border-stone-200 bg-white text-stone-700"
            }`}
          >
            {draft.twoOwners
              ? "В техпаспорте указаны два владельца: данные C.1 и C.2 различаются."
              : "Указан один владелец."}
          </p>
          <Field
            label="Год производства (ROK PRODUKCJI)"
            value={draft.year}
            onChange={(year) => updateDraft({ year })}
          />
          <Field
            label="C.1.1 — имя и фамилия владельца"
            value={draft.ownerName}
            onChange={(ownerName) => updateDraft({ ownerName })}
          />
          <Field
            label="C.1.2 — PESEL владельца"
            value={draft.pesel}
            onChange={(pesel) => updateDraft({ pesel })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="C.1.3 — индекс"
              value={draft.postalCode}
              onChange={(postalCode) => updateDraft({ postalCode })}
            />
            <Field
              label="C.1.3 — город"
              value={draft.city}
              onChange={(city) => updateDraft({ city })}
            />
            <Field
              label="C.1.3 — улица"
              value={draft.street}
              onChange={(street) => updateDraft({ street })}
            />
            <Field
              label="C.1.3 — дом и квартира"
              value={draft.building}
              onChange={(building) => updateDraft({ building })}
            />
          </div>
          <h2 className="pt-2 text-lg font-semibold">Второй владелец, C.2</h2>
          <Field
            label="C.2.1 — имя и фамилия"
            value={draft.secondOwnerName}
            onChange={(secondOwnerName) => updateDraft({ secondOwnerName })}
          />
          <Field
            label="C.2.2 — PESEL"
            value={draft.secondPesel}
            onChange={(secondPesel) => updateDraft({ secondPesel })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="C.2.3 — индекс"
              value={draft.secondPostalCode}
              onChange={(secondPostalCode) => updateDraft({ secondPostalCode })}
            />
            <Field
              label="C.2.3 — город"
              value={draft.secondCity}
              onChange={(secondCity) => updateDraft({ secondCity })}
            />
            <Field
              label="C.2.3 — улица"
              value={draft.secondStreet}
              onChange={(secondStreet) => updateDraft({ secondStreet })}
            />
            <Field
              label="C.2.3 — дом и квартира"
              value={draft.secondBuilding}
              onChange={(secondBuilding) => updateDraft({ secondBuilding })}
            />
          </div>
          <Field
            label="A — регистрационный номер"
            value={draft.registrationNumber}
            onChange={(registrationNumber) => updateDraft({ registrationNumber })}
          />
          <Field
            label="D.1 — марка"
            value={draft.make}
            onChange={(make) => updateDraft({ make })}
          />
          <Field
            label="D.2 — тип"
            value={draft.vehicleType}
            onChange={(vehicleType) => updateDraft({ vehicleType })}
          />
          <Field
            label="D.3 — модель"
            value={draft.model}
            onChange={(model) => updateDraft({ model })}
          />
          <Field label="E — VIN" value={draft.vin} onChange={(vin) => updateDraft({ vin })} />
          <fieldset className="space-y-2 text-sm">
            <legend>Оборотная сторона</legend>
            {VEHICLE_USES.map((use) => (
              <label key={use} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="vehicleUse"
                  checked={draft.vehicleUse === use}
                  onChange={() => updateDraft({ vehicleUse: use as VehicleUse })}
                />
                {use}
              </label>
            ))}
          </fieldset>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={pending !== null}
              className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
            >
              {pending === "save" ? "Сохраняем и улучшаем фото…" : "Подтвердить и сохранить"}
            </button>
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
              className="rounded-full border border-stone-300 px-5 py-3 text-sm"
            >
              К фотографиям
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={onRecognize} className="mt-8 space-y-4">
          <label className="block text-sm">
            Техпаспорт, лицевая сторона
            <input
              type="file"
              required
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setFront(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm"
            />
          </label>
          <label className="block text-sm">
            Техпаспорт, оборотная сторона
            <input
              type="file"
              required
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setBack(event.target.files?.[0] ?? null)}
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
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Фото автомобиля</legend>
            <p className="text-sm text-stone-600">
              Четыре угла, панель спереди и задние сиденья. По ним один раз собирается галерея в едином стиле.
            </p>
            {CAR_SHOTS.map(([name, label]) => (
              <label key={name} className="block text-sm">
                {label}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    setCarShots((current) => ({ ...current, [name]: file }));
                  }}
                  className="mt-1 block w-full text-sm"
                />
                {carShots[name] ? (
                  <span className="mt-1 block text-xs text-stone-500">{carShots[name]?.name}</span>
                ) : null}
              </label>
            ))}
          </fieldset>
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
            disabled={pending !== null}
            className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            {pending === "recognize" ? "Распознаём…" : "Распознать техпаспорт"}
          </button>
        </form>
      )}
    </main>
  );
}
