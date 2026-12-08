"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import CarQr from "@/components/CarQr";
import PhotoGallery from "@/components/PhotoGallery";
import { ownersDiffer, VEHICLE_USES, type VehicleUse } from "@/lib/registration";
import { decodePesel, peselHint } from "@/lib/pesel";
import {
  addCarPhoto,
  carPhotoPath,
  deleteAccount,
  deleteCar,
  deleteCarPhoto,
  getProfile,
  lookupVat,
  saveProfile,
  updateCar,
  type Profile,
  type ProfileCar,
  type ProfileVat,
} from "@/lib/profile-api";
import { reviewPageUrl } from "@/lib/reviews-api";
import { supabase } from "@/lib/supabase";

const inputClass =
  "mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none ring-amber-700 focus:ring-2";

const REAL_SLOTS = [
  ["frontLeft", "передний левый"],
  ["frontRight", "передний правый"],
  ["rearLeft", "задний левый"],
  ["rearRight", "задний правый"],
  ["dashboard", "панель"],
  ["rearSeats", "задние сиденья"],
] as const;

const LEGACY_SLOTS = [
  ["front", "спереди"],
  ["side", "сбоку"],
  ["rear", "сзади"],
  ["interior", "салон"],
] as const;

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
      <input value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} />
    </label>
  );
}

function asVehicleUse(value: string): VehicleUse {
  return value === "Такси" ? "Такси" : "Авто для регистрации в такси";
}

export default function ProfileCabinet() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [kind, setKind] = useState<"individual" | "legal_entity" | "">("");
  const [fullName, setFullName] = useState("");
  const [pesel, setPesel] = useState("");
  const [nip, setNip] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [vat, setVat] = useState<ProfileVat | null>(null);
  const [cars, setCars] = useState<ProfileCar[]>([]);
  const [tabs, setTabs] = useState<Record<string, "info" | "extra">>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [confirmCar, setConfirmCar] = useState<string | null>(null);
  const [accountPhrase, setAccountPhrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    supabase.auth.getSession().then(async ({ data }) => {
      const token = data.session?.access_token;
      if (!token) {
        router.replace("/login");
        return;
      }
      try {
        const loaded = await getProfile(token);
        if (ignore) {
          return;
        }
        setProfile(loaded);
        setKind(loaded.kind ?? "");
        setFullName(loaded.fullName);
        setPesel(loaded.pesel);
        setNip(loaded.nip);
        setCompanyName(loaded.companyName);
        setVat(loaded.vat);
        setCars(loaded.cars);
      } catch (loadError) {
        if (!ignore) {
          setError(loadError instanceof Error ? loadError.message : "Не удалось открыть кабинет");
        }
      } finally {
        if (!ignore) {
          setReady(true);
        }
      }
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  const photoKey = cars
    .map(
      (car) =>
        `${car.id}:${car.photos.join(",")}:${car.photoUrls ? Object.values(car.photoUrls).join(",") : ""}`,
    )
    .join("|");

  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    async function loadPhotos() {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) {
        return;
      }
      const next: Record<string, string> = {};
      for (const car of cars) {
        for (const slot of car.photos) {
          if (car.photoUrls?.[slot]) {
            continue;
          }
          const response = await fetch(carPhotoPath(car.id, slot), {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!response.ok) {
            continue;
          }
          const url = URL.createObjectURL(await response.blob());
          if (cancelled) {
            URL.revokeObjectURL(url);
            continue;
          }
          created.push(url);
          next[`${car.id}:${slot}`] = url;
        }
      }
      if (!cancelled) {
        setPhotos(next);
      }
    }
    void loadPhotos();
    return () => {
      cancelled = true;
      for (const url of created) {
        URL.revokeObjectURL(url);
      }
    };
  }, [photoKey]);

  async function tokenOrRedirect(): Promise<string | null> {
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    if (!token) {
      router.replace("/login");
      return null;
    }
    return token;
  }

  function replaceCar(next: ProfileCar) {
    setCars((current) => current.map((car) => (car.id === next.id ? next : car)));
  }

  async function onSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (kind !== "individual" && kind !== "legal_entity") {
      setError("Выберите тип: физлицо или юрлицо");
      return;
    }
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending("profile");
    try {
      const saved = await saveProfile(token, { kind, fullName, pesel, nip, companyName });
      setProfile(saved);
      setPesel(saved.pesel);
      setNip(saved.nip);
      setCompanyName(saved.companyName);
      setVat(saved.vat);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Не удалось сохранить профиль");
    } finally {
      setPending(null);
    }
  }

  async function onVat() {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending("vat");
    try {
      const result = await lookupVat(token, nip);
      if (!result.found) {
        setVat(null);
        setError("В белом списке VAT не найден");
        return;
      }
      setNip(result.nip);
      setCompanyName(result.name);
      setVat({
        name: result.name,
        status: result.status,
        address: result.address,
        regon: result.regon,
      });
    } catch (vatError) {
      setError(vatError instanceof Error ? vatError.message : "Не удалось подтянуть данные VAT");
    } finally {
      setPending(null);
    }
  }

  async function onSaveCar(car: ProfileCar) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`car:${car.id}`);
    try {
      replaceCar(await updateCar(token, car.id, car));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Не удалось сохранить автомобиль");
    } finally {
      setPending(null);
    }
  }

  async function onDeleteCar(id: string) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`delete:${id}`);
    try {
      await deleteCar(token, id);
      setCars((current) => current.filter((car) => car.id !== id));
      setConfirmCar(null);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Не удалось удалить автомобиль");
    } finally {
      setPending(null);
    }
  }

  async function onAddPhoto(car: ProfileCar, slot: ProfileCar["photos"][number], file: File) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`photo:${car.id}:${slot}`);
    try {
      replaceCar(await addCarPhoto(token, car.id, slot, file));
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Не удалось добавить фото");
    } finally {
      setPending(null);
    }
  }

  async function onDeletePhoto(car: ProfileCar, slot: ProfileCar["photos"][number]) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`photo:${car.id}:${slot}`);
    try {
      replaceCar(await deleteCarPhoto(token, car.id, slot));
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Не удалось удалить фото");
    } finally {
      setPending(null);
    }
  }

  async function onDeleteAccount() {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending("account");
    try {
      await deleteAccount(token);
      await supabase.auth.signOut();
      router.replace("/");
      router.refresh();
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Не удалось удалить аккаунт";
      setError(message);
      if (message.includes("Данные кабинета удалены")) {
        await supabase.auth.signOut();
        router.replace("/");
      }
      setPending(null);
    }
  }

  const decoded = decodePesel(pesel);
  const peselText = pesel.trim().length === 0 ? null : peselHint(decoded);

  if (!ready || !profile) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-16">
        <p className="text-sm text-stone-600">{error ?? "Открываем кабинет…"}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Личный кабинет</h1>
      <p className="mt-2 text-sm text-stone-600">{profile.email ?? "Почта не указана"}</p>
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}

      <form onSubmit={onSaveProfile} className="mt-8 space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
        <fieldset className="space-y-2 text-sm">
          <legend className="font-medium">Тип</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="kind"
              checked={kind === "individual"}
              onChange={() => setKind("individual")}
            />
            Физлицо
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="kind"
              checked={kind === "legal_entity"}
              onChange={() => setKind("legal_entity")}
            />
            Юрлицо
          </label>
        </fieldset>

        {kind === "individual" ? (
          <>
            <Field label="Имя и фамилия" value={fullName} onChange={setFullName} />
            <Field label="PESEL" value={pesel} onChange={setPesel} />
            {decoded.ok ? (
              <p className="text-sm text-stone-700">
                Дата рождения: {decoded.birthDate}. Пол: {decoded.sex}.
              </p>
            ) : peselText ? (
              <p className="text-sm text-stone-500">{peselText}</p>
            ) : null}
          </>
        ) : null}

        {kind === "legal_entity" ? (
          <>
            <Field label="Название" value={companyName} onChange={setCompanyName} />
            <Field label="NIP" value={nip} onChange={setNip} />
            <button
              type="button"
              onClick={() => void onVat()}
              disabled={pending !== null}
              className="rounded-full border border-stone-300 px-4 py-2 text-sm disabled:opacity-60"
            >
              {pending === "vat" ? "Подтягиваем…" : "Подтянуть данные"}
            </button>
            {vat ? (
              <dl className="space-y-1 text-sm text-stone-700">
                <div>Название: {vat.name || "—"}</div>
                <div>Статус VAT: {vat.status || "—"}</div>
                <div>Адрес: {vat.address || "—"}</div>
                <div>REGON: {vat.regon || "—"}</div>
              </dl>
            ) : null}
          </>
        ) : null}

        <button
          type="submit"
          disabled={pending !== null || kind === ""}
          className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          {pending === "profile" ? "Сохраняем…" : "Сохранить профиль"}
        </button>
      </form>

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold">Мои автомобили</h2>
          <Link
            href="/add-car"
            className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700"
          >
            Добавить авто
          </Link>
        </div>
        {cars.length === 0 ? (
          <p className="mt-4 text-sm text-stone-600">Пока нет автомобилей.</p>
        ) : (
          <ul className="mt-4 space-y-6">
            {cars.map((car) => {
              const tab = tabs[car.id] ?? "info";
              const use = asVehicleUse(car.vehicleUse);
              const two = ownersDiffer({ ...car, vehicleUse: use, twoOwners: false });
              return (
                <li key={car.id} className="rounded-2xl border border-stone-200 bg-white p-5">
                  <h3 className="text-xl font-semibold">
                    {car.make} {car.model}
                  </h3>
                  {car.registrationNumber ? (
                    <CarQr registrationNumber={car.registrationNumber} />
                  ) : (
                    <p className="mt-2 text-sm text-stone-500">
                      QR появится, когда будет регистрационный номер.
                    </p>
                  )}
                  <div className="mt-4 flex gap-2 text-sm">
                    <button
                      type="button"
                      onClick={() => setTabs((current) => ({ ...current, [car.id]: "info" }))}
                      className={`rounded-full px-3 py-2 ${tab === "info" ? "bg-stone-900 text-white" : "border border-stone-300"}`}
                    >
                      Информация
                    </button>
                    <button
                      type="button"
                      onClick={() => setTabs((current) => ({ ...current, [car.id]: "extra" }))}
                      className={`rounded-full px-3 py-2 ${tab === "extra" ? "bg-stone-900 text-white" : "border border-stone-300"}`}
                    >
                      Дополнительные возможности
                    </button>
                  </div>

                  {tab === "info" ? (
                    <div className="mt-5 space-y-4">
                      <p className="text-sm text-stone-600">
                        {two
                          ? "В техпаспорте указаны два владельца."
                          : "Указан один владелец."}
                      </p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Марка" value={car.make} onChange={(make) => replaceCar({ ...car, make })} />
                        <Field label="Модель" value={car.model} onChange={(model) => replaceCar({ ...car, model })} />
                        <Field label="Год" value={car.year} onChange={(year) => replaceCar({ ...car, year })} />
                        <Field label="VIN" value={car.vin} onChange={(vin) => replaceCar({ ...car, vin })} />
                        <Field
                          label="Регистрационный номер"
                          value={car.registrationNumber}
                          onChange={(registrationNumber) => replaceCar({ ...car, registrationNumber })}
                        />
                        <Field
                          label="Тип"
                          value={car.vehicleType}
                          onChange={(vehicleType) => replaceCar({ ...car, vehicleType })}
                        />
                        <Field
                          label="Владелец"
                          value={car.ownerName}
                          onChange={(ownerName) => replaceCar({ ...car, ownerName })}
                        />
                        <Field label="PESEL владельца" value={car.pesel} onChange={(value) => replaceCar({ ...car, pesel: value })} />
                        <Field label="Индекс" value={car.postalCode} onChange={(postalCode) => replaceCar({ ...car, postalCode })} />
                        <Field label="Город" value={car.city} onChange={(city) => replaceCar({ ...car, city })} />
                        <Field label="Улица" value={car.street} onChange={(street) => replaceCar({ ...car, street })} />
                        <Field label="Дом и квартира" value={car.building} onChange={(building) => replaceCar({ ...car, building })} />
                        <Field
                          label="Второй владелец"
                          value={car.secondOwnerName}
                          onChange={(secondOwnerName) => replaceCar({ ...car, secondOwnerName })}
                        />
                        <Field
                          label="PESEL второго владельца"
                          value={car.secondPesel}
                          onChange={(secondPesel) => replaceCar({ ...car, secondPesel })}
                        />
                        <Field
                          label="Индекс второго владельца"
                          value={car.secondPostalCode}
                          onChange={(secondPostalCode) => replaceCar({ ...car, secondPostalCode })}
                        />
                        <Field
                          label="Город второго владельца"
                          value={car.secondCity}
                          onChange={(secondCity) => replaceCar({ ...car, secondCity })}
                        />
                        <Field
                          label="Улица второго владельца"
                          value={car.secondStreet}
                          onChange={(secondStreet) => replaceCar({ ...car, secondStreet })}
                        />
                        <Field
                          label="Дом второго владельца"
                          value={car.secondBuilding}
                          onChange={(secondBuilding) => replaceCar({ ...car, secondBuilding })}
                        />
                      </div>
                      <fieldset className="space-y-2 text-sm">
                        <legend>Пометка</legend>
                        {VEHICLE_USES.map((item) => (
                          <label key={item} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`use-${car.id}`}
                              checked={use === item}
                              onChange={() => replaceCar({ ...car, vehicleUse: item })}
                            />
                            {item}
                          </label>
                        ))}
                      </fieldset>
                      <div>
                        <h4 className="text-sm font-medium">Фото</h4>
                        <PhotoGallery
                          photos={[...REAL_SLOTS, ...LEGACY_SLOTS].flatMap(([slot, label]) => {
                            const url = car.photoUrls?.[slot] ?? photos[`${car.id}:${slot}`];
                            return url ? [{ src: url, alt: label }] : [];
                          })}
                        />
                        <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
                          {[
                            ...REAL_SLOTS,
                            ...LEGACY_SLOTS.filter(([slot]) => car.photos.includes(slot)),
                          ].map(([slot, label]) => {
                            const url = car.photoUrls?.[slot] ?? photos[`${car.id}:${slot}`];
                            return (
                              <li key={slot} className="rounded-2xl border border-stone-200 p-3 text-sm">
                                <p>{label}</p>
                                {url ? null : <p className="mt-2 text-stone-500">Нет фото</p>}
                                <label className="mt-2 block text-xs text-amber-800">
                                  {car.photos.includes(slot) ? "Заменить" : "Добавить"}
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="mt-1 block w-full"
                                    onChange={(event) => {
                                      const file = event.target.files?.[0];
                                      if (file) {
                                        void onAddPhoto(car, slot, file);
                                      }
                                      event.target.value = "";
                                    }}
                                  />
                                </label>
                                {car.photos.includes(slot) ? (
                                  <button
                                    type="button"
                                    className="mt-2 text-xs text-red-700"
                                    onClick={() => void onDeletePhoto(car, slot)}
                                  >
                                    Удалить фото
                                  </button>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                      <div>
                        <h4 className="text-sm font-medium">Отзывы</h4>
                        {car.reviews.length === 0 ? (
                          <p className="mt-2 text-sm text-stone-600">Отзывов пока нет.</p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {car.reviews.map((review) => (
                              <li key={review.id} className="text-sm">
                                <p className="font-medium">
                                  {review.reviewer} · {review.rating}/5
                                </p>
                                <p className="text-stone-600">{review.text}</p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          disabled={pending !== null}
                          onClick={() => void onSaveCar(car)}
                          className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white disabled:opacity-60"
                        >
                          {pending === `car:${car.id}` ? "Сохраняем…" : "Сохранить авто"}
                        </button>
                        {confirmCar === car.id ? (
                          <button
                            type="button"
                            disabled={pending !== null}
                            onClick={() => void onDeleteCar(car.id)}
                            className="rounded-full border border-red-300 px-5 py-3 text-sm text-red-700"
                          >
                            Да, удалить авто
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmCar(car.id)}
                            className="rounded-full border border-stone-300 px-5 py-3 text-sm"
                          >
                            Удалить авто
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <dl className="mt-5 space-y-2 text-sm text-stone-700">
                      <div>Класс: {car.carClass ?? "не присвоен"}</div>
                      <div>Сертификат: {car.certificate}</div>
                      <div>
                        QR для отзывов:{" "}
                        {car.registrationNumber
                          ? reviewPageUrl(car.registrationNumber)
                          : "нужен регистрационный номер"}
                      </div>
                      <div>Продвижение в каталоге: {car.promotion}</div>
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-12 rounded-2xl border border-red-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Удалить аккаунт</h2>
        <p className="mt-2 text-sm text-stone-600">
          Будут удалены профиль, автомобили и вход. Чтобы подтвердить, введите УДАЛИТЬ.
        </p>
        <input
          value={accountPhrase}
          onChange={(event) => setAccountPhrase(event.target.value)}
          className={`${inputClass} mt-3 max-w-xs`}
          aria-label="Подтверждение удаления аккаунта"
        />
        <button
          type="button"
          disabled={pending !== null || accountPhrase !== "УДАЛИТЬ"}
          onClick={() => void onDeleteAccount()}
          className="mt-4 block rounded-full border border-red-300 px-5 py-3 text-sm text-red-700 disabled:opacity-60"
        >
          {pending === "account" ? "Удаляем…" : "Удалить аккаунт"}
        </button>
      </section>
    </main>
  );
}
