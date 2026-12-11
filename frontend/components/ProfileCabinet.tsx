"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import CarQr from "@/components/CarQr";
import PhotoGallery from "@/components/PhotoGallery";
import { Button } from "@/components/ui/Button";
import { ownersDiffer, VEHICLE_USES, type VehicleUse } from "@/lib/registration";
import {
  addSourcePhotos,
  deleteAccount,
  deleteCar,
  deleteSourcePhoto,
  generateCatalogPhotos,
  processMinimalPhotos,
  processStudioPhotos,
  formatVatDate,
  getProfile,
  getVerification,
  updateCar,
  type Profile,
  type ProfileCar,
  type VerificationView,
} from "@/lib/profile-api";
import { reviewPageUrl } from "@/lib/reviews-api";
import { OfficeHeader, officeTitle } from "@/components/OfficeNav";
import VerificationOffice from "@/components/VerificationOffice";
import VerificationMark, { markStatus, type MarkStatus } from "@/components/VerificationMark";
import { useWorkspace } from "@/components/WorkspaceContext";
import { getSupabase } from "@/lib/supabase";

const inputClass =
  "mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none ring-accent focus:ring-2";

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

function shown(value: string): string {
  return value.trim() || "—";
}

const FACT_FIELD: Record<string, string> = {
  Имя: "givenNames",
  Фамилия: "surname",
  PESEL: "pesel",
  "Дата рождения": "birthDate",
  Название: "companyName",
  NIP: "nip",
};

function fieldMark(label: string, verification: VerificationView | null): MarkStatus | null {
  const fact = verification?.facts.find((item) => item.field === FACT_FIELD[label]);
  return markStatus(fact?.status ?? verification?.status);
}

function FactRows({ rows, verification }: { rows: Array<[string, string]>; verification: VerificationView | null }) {
  return (
    <dl className="mt-4 space-y-1 text-sm text-ink">
      {rows.map(([label, value]) => {
        const mark = fieldMark(label, verification);
        return (
          <div key={label} className="flex items-center gap-2">
            <span>
              <span className="text-muted">{label}: </span>
              {value}
            </span>
            {mark ? <VerificationMark status={mark} /> : null}
          </div>
        );
      })}
    </dl>
  );
}

function IndividualFacts({ profile, verification }: { profile: Profile; verification: VerificationView | null }) {
  const rows: Array<[string, string]> = [
    ["Имя", shown(profile.firstName)],
    ["Фамилия", shown(profile.lastName)],
    ["PESEL", shown(profile.pesel)],
    ["Дата рождения", shown(profile.birthDate || profile.peselInfo?.birthDate || "")],
    ["Пол", shown(profile.sex || profile.peselInfo?.sex || "")],
    ["E-mail", shown(profile.email ?? "")],
  ];
  return <FactRows rows={rows} verification={verification} />;
}

function CompanyFacts({ profile, verification }: { profile: Profile; verification: VerificationView | null }) {
  const address = profile.vat?.workingAddress || profile.vat?.address || "";
  const rows = [
    profile.vat?.name || profile.companyName ? ["Название", profile.vat?.name || profile.companyName] : null,
    profile.nip ? ["NIP", profile.nip] : null,
    profile.vat?.status ? ["Статус VAT", profile.vat.status] : null,
    address ? ["Адрес", address] : null,
    profile.vat?.registrationDate ? ["Дата регистрации", formatVatDate(profile.vat.registrationDate)] : null,
    profile.vat?.regon ? ["REGON", profile.vat.regon] : null,
  ].filter((row): row is [string, string] => row !== null && row[1].length > 0);
  if (rows.length === 0) {
    return null;
  }
  return <FactRows rows={rows} verification={verification} />;
}

function asVehicleUse(value: string): VehicleUse {
  return value === "Такси" ? "Такси" : "Авто для регистрации в такси";
}

export default function ProfileCabinet() {
  const router = useRouter();
  const { accessToken, workspace } = useWorkspace();
  const [verification, setVerification] = useState<VerificationView | null>(null);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [cars, setCars] = useState<ProfileCar[]>([]);
  const [tabs, setTabs] = useState<Record<string, "info" | "extra">>({});
  const [confirmCar, setConfirmCar] = useState<string | null>(null);
  const [accountPhrase, setAccountPhrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    void getSupabase().then(async (client) => {
      if (!client) {
        if (!ignore) {
          setError("Вход не подключён.");
          setReady(true);
        }
        return;
      }
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
        if (!token) {
        router.replace("/login?next=/profile");
        return;
      }
      try {
        const loaded = await getProfile(token);
        if (ignore) {
          return;
        }
        setProfile(loaded);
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

  useEffect(() => {
    if (!accessToken || !workspace) {
      setVerification(null);
      return;
    }
    let ignore = false;
    getVerification(accessToken, workspace.id)
      .then((loaded) => {
        if (!ignore) {
          setVerification(loaded);
        }
      })
      .catch(() => {
        if (!ignore) {
          setVerification(null);
        }
      });
    return () => {
      ignore = true;
    };
  }, [accessToken, workspace]);

  async function tokenOrRedirect(): Promise<string | null> {
    const client = await getSupabase();
    const token = client
      ? (await client.auth.getSession()).data.session?.access_token
      : null;
    if (!token) {
      router.replace("/login");
      return null;
    }
    return token;
  }

  function replaceCar(next: ProfileCar) {
    setCars((current) => current.map((car) => (car.id === next.id ? next : car)));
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

  async function onAddSources(car: ProfileCar, files: File[]) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token || files.length === 0) {
      return;
    }
    setPending(`sources:${car.id}`);
    try {
      replaceCar(await addSourcePhotos(token, car.id, files));
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Не удалось добавить фото");
    } finally {
      setPending(null);
    }
  }

  async function onDeleteSource(car: ProfileCar, photoId: string) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`source:${photoId}`);
    try {
      replaceCar(await deleteSourcePhoto(token, car.id, photoId));
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Не удалось удалить фото");
    } finally {
      setPending(null);
    }
  }

  async function onProcessStudio(car: ProfileCar) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`studio:${car.id}`);
    try {
      replaceCar(await processStudioPhotos(token, car.id));
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Не удалось сделать студийную обработку");
    } finally {
      setPending(null);
    }
  }

  async function onProcessMinimal(car: ProfileCar) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`minimal:${car.id}`);
    try {
      replaceCar(await processMinimalPhotos(token, car.id));
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Не удалось обработать фото");
    } finally {
      setPending(null);
    }
  }

  async function onGenerateCatalog(car: ProfileCar) {
    setError(null);
    const token = await tokenOrRedirect();
    if (!token) {
      return;
    }
    setPending(`catalog:${car.id}`);
    try {
      replaceCar(await generateCatalogPhotos(token, car.id));
    } catch (photoError) {
      setError(
        photoError instanceof Error ? photoError.message : "Не удалось сформировать фото для каталога",
      );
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
      const client = await getSupabase();
      await client?.auth.signOut().catch(() => undefined);
      window.location.assign("/");
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Не удалось удалить аккаунт";
      if (message.includes("Данные кабинета удалены")) {
        const client = await getSupabase();
        await client?.auth.signOut().catch(() => undefined);
        window.location.assign("/");
        return;
      }
      setError(message);
      setPending(null);
    }
  }

  if (!ready || !profile) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-16">
        <p className="text-sm text-muted">{error ?? "Открываем кабинет…"}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <OfficeHeader
        title={officeTitle(profile.kind === "individual")}
        email={profile.kind === "individual" ? undefined : profile.email}
      >
        {profile.kind === "individual" ? (
          <IndividualFacts
            profile={profile}
            verification={verification?.profileType === "INDIVIDUAL" ? verification : null}
          />
        ) : (
          <CompanyFacts
            profile={profile}
            verification={verification?.profileType === "LEGAL_ENTITY" ? verification : null}
          />
        )}
      </OfficeHeader>
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
      <VerificationOffice
        onUpdated={() => {
          void getSupabase().then(async (client) => {
            const token = client
              ? (await client.auth.getSession()).data.session?.access_token
              : null;
            if (!token) {
              return;
            }
            const loaded = await getProfile(token);
            setProfile(loaded);
            if (workspace) {
              setVerification(await getVerification(token, workspace.id));
            }
          }).catch(() => undefined);
        }}
      />

      <section className="mt-10">
        <h2 className="text-2xl font-semibold">Мои автомобили</h2>
        {cars.length === 0 ? (
          <p className="mt-4 text-sm text-muted">Пока нет автомобилей.</p>
        ) : (
          <ul className="mt-4 space-y-6">
            {cars.map((car) => {
              const tab = tabs[car.id] ?? "info";
              const use = asVehicleUse(car.vehicleUse);
              const two = ownersDiffer(car);
              return (
                <li key={car.id} className="rounded-card border border-line bg-surface p-5">
                  <h3 className="text-xl font-semibold">
                    {car.make} {car.model}
                  </h3>
                  {car.registrationNumber ? (
                    <CarQr registrationNumber={car.registrationNumber} />
                  ) : (
                    <p className="mt-2 text-sm text-muted">
                      QR появится, когда будет регистрационный номер.
                    </p>
                  )}
                  <div className="mt-4 flex gap-2 text-sm">
                    <button
                      type="button"
                      onClick={() => setTabs((current) => ({ ...current, [car.id]: "info" }))}
                      className={`rounded-button px-3 py-2 ${tab === "info" ? "bg-accent text-ink" : "border border-line bg-surface"}`}
                    >
                      Информация
                    </button>
                    <button
                      type="button"
                      onClick={() => setTabs((current) => ({ ...current, [car.id]: "extra" }))}
                      className={`rounded-button px-3 py-2 ${tab === "extra" ? "bg-accent text-ink" : "border border-line bg-surface"}`}
                    >
                      Дополнительные возможности
                    </button>
                  </div>

                  {tab === "info" ? (
                    <div className="mt-5 space-y-4">
                      <p className="text-sm text-muted">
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
                        <h4 className="text-sm font-medium">Загруженные фото</h4>
                        {car.sourcePhotos.length === 0 ? (
                          <p className="mt-2 text-sm text-muted">Фото пока нет.</p>
                        ) : (
                          <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
                            {car.sourcePhotos.map((photo, index) => (
                              <li key={photo.id} className="rounded-card border border-line p-3 text-sm">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={photo.url}
                                  alt={`Фото ${index + 1}`}
                                  className="h-28 w-full rounded-xl object-cover"
                                />
                                <button
                                  type="button"
                                  disabled={pending !== null}
                                  onClick={() => void onDeleteSource(car, photo.id)}
                                  className="mt-2 text-xs text-red-700 disabled:opacity-60"
                                >
                                  {pending === `source:${photo.id}` ? "Удаляем…" : "Удалить"}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        <label className="mt-3 block text-xs text-ink">
                          Добавить фото
                          <input
                            type="file"
                            multiple
                            accept="image/jpeg,image/png,image/webp"
                            className="mt-1 block w-full"
                            onChange={(event) => {
                              const files = Array.from(event.target.files ?? []);
                              if (files.length > 0) {
                                void onAddSources(car, files);
                              }
                              event.target.value = "";
                            }}
                          />
                        </label>
                        <p className="mt-3 text-xs text-muted">
                          Для внешних фото нужно реальное фото спереди-сбоку. Салон слегка улучшается только по настоящим фото салона.
                        </p>
                        <div className="mt-4 flex flex-wrap gap-3">
                          <Button
                            type="button"
                            disabled={pending !== null || car.sourcePhotos.length === 0}
                            onClick={() => void onGenerateCatalog(car)}
                          >
                            {pending === `catalog:${car.id}`
                              ? "Формируем фото…"
                              : "Сформировать фото для каталога"}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={pending !== null || car.sourcePhotos.length === 0}
                            onClick={() => void onProcessMinimal(car)}
                          >
                            {pending === `minimal:${car.id}`
                              ? "Обрабатываем фото…"
                              : "Обработать фото (минимум)"}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={pending !== null || car.sourcePhotos.length === 0}
                            onClick={() => void onProcessStudio(car)}
                          >
                            {pending === `studio:${car.id}` ? "Делаем студию…" : "Студийная обработка"}
                          </Button>
                        </div>
                        <p className="mt-3 text-xs text-muted">
                          Минимальная обработка оставляет ту же машину, надписи, наклейки и повреждения. Фон становится светлым. Лампа TAXI с крыши убирается. Крупные кадры повреждений добавляются в конец.
                        </p>
                        <p className="mt-2 text-xs text-muted">
                          Студийная обработка ставит автомобиль по центру круглого подиума на светло-серой циклораме. Ракурс, лампа TAXI, наклейки, номер и повреждения остаются как на исходном фото.
                        </p>
                        {car.catalogPhotos.length > 0 ? (
                          <div className="mt-4">
                            <h4 className="text-sm font-medium">Фото для каталога</h4>
                            <PhotoGallery
                              photos={car.catalogPhotos.map((photo) => ({
                                src: photo.url,
                                alt: photo.angle,
                              }))}
                            />
                          </div>
                        ) : null}
                        {car.minimalPhotos.length > 0 ? (
                          <div className="mt-4">
                            <h4 className="text-sm font-medium">Минимальная обработка</h4>
                            <PhotoGallery
                              photos={car.minimalPhotos.map((photo) => ({
                                src: photo.url,
                                alt: photo.label,
                              }))}
                            />
                          </div>
                        ) : null}
                        {car.studioPhotos.length > 0 ? (
                          <div className="mt-4">
                            <h4 className="text-sm font-medium">Студийная обработка</h4>
                            <PhotoGallery
                              photos={car.studioPhotos.map((photo) => ({
                                src: photo.url,
                                alt: photo.label,
                              }))}
                            />
                          </div>
                        ) : null}
                      </div>
                      <div>
                        <h4 className="text-sm font-medium">Отзывы</h4>
                        {car.reviews.length === 0 ? (
                          <p className="mt-2 text-sm text-muted">Отзывов пока нет.</p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {car.reviews.map((review) => (
                              <li key={review.id} className="text-sm">
                                <p className="font-medium">
                                  {review.reviewer} · {review.rating}/5
                                </p>
                                <p className="text-muted">{review.text}</p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <Button type="button" disabled={pending !== null} onClick={() => void onSaveCar(car)}>
                          {pending === `car:${car.id}` ? "Сохраняем…" : "Сохранить авто"}
                        </Button>
                        {confirmCar === car.id ? (
                          <button
                            type="button"
                            disabled={pending !== null}
                            onClick={() => void onDeleteCar(car.id)}
                            className="rounded-button border border-red-300 px-5 py-3 text-sm text-red-700"
                          >
                            Да, удалить авто
                          </button>
                        ) : (
                          <Button type="button" variant="secondary" onClick={() => setConfirmCar(car.id)}>
                            Удалить авто
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <dl className="mt-5 space-y-2 text-sm text-muted">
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

      <section className="mt-12 rounded-card border border-red-200 bg-surface p-5">
        <h2 className="text-lg font-semibold">Удалить аккаунт</h2>
        <p className="mt-2 text-sm text-muted">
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
          className="mt-4 block rounded-button border border-red-300 px-5 py-3 text-sm text-red-700 disabled:opacity-60"
        >
          {pending === "account" ? "Удаляем…" : "Удалить аккаунт"}
        </button>
      </section>
    </main>
  );
}
