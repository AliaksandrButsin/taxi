"use client";

import Link from "next/link";
import OfficeNav from "@/components/OfficeNav";
import { useRouter } from "next/navigation";
import { DragEvent, FormEvent, useEffect, useRef, useState } from "react";
import { classifyUploads, createCar, recognizeRegistration, type UploadKind } from "@/lib/cars-api";
import { useWorkspace } from "@/components/WorkspaceContext";
import {
  ownersDiffer,
  VEHICLE_USES,
  type RegistrationDraft,
  type VehicleUse,
} from "@/lib/registration";
import { getSupabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";

const MAX_BYTES = 5 * 1024 * 1024;

const MAX_CAR_PHOTOS = 12;
const MAX_FILES = 15;

type UploadRole = Exclude<UploadKind, "unknown">;

type UploadItem = {
  id: string;
  file: File;
  role: UploadRole | "";
  classLabel: string;
  manual: boolean;
  preview: string;
};

const REQUIREMENTS = [
  { role: "registration" as const, title: "Техпаспорт (2 стороны)", hint: "Лицевая и оборотная одного бланка" },
  { role: "car" as const, title: "Фото авто с номером", hint: "Номер должен быть виден" },
];

function isImage(file: File): boolean {
  return file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp";
}

function uploadIssue(items: UploadItem[]): string | null {
  const registration = items.filter((item) => item.role === "registration").length;
  const cars = items.filter((item) => item.role === "car").length;
  if (items.length === 0) {
    return "Загрузите документы и фото";
  }
  if (items.length > MAX_FILES) {
    return "Можно загрузить не больше 15 файлов";
  }
  if (items.some((item) => item.file.size > MAX_BYTES)) {
    return "Каждое фото должно быть не больше 5 МБ";
  }
  if (items.some((item) => item.role === "")) {
    return "У каждого файла должен быть тип";
  }
  if (registration !== 2) {
    return "Нужны две стороны одного техпаспорта";
  }
  if (cars < 1) {
    return "Нужно хотя бы одно фото автомобиля с номером";
  }
  if (cars > MAX_CAR_PHOTOS) {
    return "Можно загрузить не больше 12 фото автомобиля";
  }
  return null;
}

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
  const { workspace } = useWorkspace();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [sideNote, setSideNote] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [rodoAccepted, setRodoAccepted] = useState(false);
  const [draft, setDraft] = useState<RegistrationDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"recognize" | "save" | null>(null);

  useEffect(() => {
    let ignore = false;
    let unsubscribe = () => {};
    void getSupabase().then((client) => {
      if (ignore) {
        return;
      }
      if (!client) {
        setSignedIn(false);
        setReady(true);
        return;
      }
      void client.auth.getSession().then(({ data }) => {
        if (!ignore) {
          setSignedIn(Boolean(data.session));
          setReady(true);
        }
      });
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        if (ignore) {
          return;
        }
        setSignedIn(Boolean(session));
        setReady(true);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      ignore = true;
      unsubscribe();
    };
  }, []);

  const itemsRef = useRef<UploadItem[]>([]);
  itemsRef.current = items;
  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.preview);
      }
    };
  }, []);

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
    const client = await getSupabase();
    if (!client) {
      return null;
    }
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? null;
  }

  const fileKey = items.map((item) => item.id).join(",");

  useEffect(() => {
    if (!rodoAccepted || items.length === 0) {
      return;
    }
    let cancelled = false;
    const current = items;
    setSorting(true);
    const body = new FormData();
    for (const item of current) {
      body.append("documents", item.file);
    }
    body.append("rodoAccepted", "true");
    accessToken()
      .then((token) => {
        if (!token) {
          throw new Error("Войдите, чтобы добавить автомобиль");
        }
        return classifyUploads(token, body);
      })
      .then((classified) => {
        if (cancelled) {
          return;
        }
        setSideNote(classified.sideMessage);
        setItems((existing) =>
          existing.map((item) => {
            const index = current.findIndex((candidate) => candidate.id === item.id);
            if (item.manual || index < 0) {
              return item;
            }
            const kind = classified.kinds[index];
            const role = kind === "registration" || kind === "car" ? kind : "";
            return { ...item, role, classLabel: classified.labels[index] ?? "" };
          }),
        );
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setSideNote("");
          setError(reason instanceof Error ? reason.message : "Не удалось определить типы файлов. Выберите их вручную у каждого снимка.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSorting(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [rodoAccepted, fileKey]);

  function addFiles(files: File[]) {
    const images = files.filter(isImage);
    if (images.length !== files.length) {
      setError("Нужны фотографии JPEG, PNG или WebP");
    }
    if (images.length === 0) {
      return;
    }
    setItems((current) => {
      const next = [
        ...current,
        ...images.map((file) => ({
          id: `${file.name}-${file.size}-${file.lastModified}-${current.length}-${Math.random()}`,
          file,
          role: "" as const,
          classLabel: "",
          manual: false,
          preview: URL.createObjectURL(file),
        })),
      ];
      for (const dropped of next.slice(MAX_FILES)) {
        URL.revokeObjectURL(dropped.preview);
      }
      return next.slice(0, MAX_FILES);
    });
    if (images.length + items.length > MAX_FILES) {
      setError("Можно загрузить не больше 15 файлов");
    }
  }

  function setRole(id: string, role: UploadRole | "") {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, role, manual: true } : item)),
    );
  }

  function removeItem(id: string) {
    setItems((current) => {
      const target = current.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.preview);
      }
      return current.filter((item) => item.id !== id);
    });
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    addFiles(Array.from(event.dataTransfer.files));
  }

  async function onRecognize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const issue = uploadIssue(items);
    if (issue) {
      setError(issue);
      return;
    }
    if (!rodoAccepted) {
      setError("Нужно согласие на хранение данных по RODO");
      return;
    }
    const registration = items.filter((item) => item.role === "registration");
    const cars = items.filter((item) => item.role === "car");
    const token = await accessToken();
    if (!token) {
      setSignedIn(false);
      setError("Войдите, чтобы добавить автомобиль");
      return;
    }
    const body = new FormData();
    body.append("registrationFront", registration[0].file);
    body.append("registrationBack", registration[1].file);
    if (workspace) {
      body.append("profileId", workspace.id);
    }
    for (const item of cars) {
      body.append("carPhotos", item.file);
    }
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
    const issue = uploadIssue(items);
    if (!draft || issue) {
      setError(issue ?? "Нужны документы и хотя бы одно фото автомобиля");
      return;
    }
    const registration = items.filter((item) => item.role === "registration");
    const cars = items.filter((item) => item.role === "car");
    const token = await accessToken();
    if (!token) {
      setSignedIn(false);
      setError("Войдите, чтобы добавить автомобиль");
      return;
    }
    const body = new FormData();
    body.append("registrationFront", registration[0].file);
    body.append("registrationBack", registration[1].file);
    if (workspace) {
      body.append("profileId", workspace.id);
    }
    for (const item of cars) {
      body.append("carPhotos", item.file);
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
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-wide text-muted">Личный офис</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Добавить авто</h1>
      <OfficeNav />
      <p className="mt-2 text-sm leading-6 text-muted">
        Загрузите обе стороны техпаспорта и фото автомобиля, где виден номер.
        Паспорт и документ компании проверяются в личном офисе. Если вы исправите распознанные графы, сохранится ваша версия. Данные попадут в базу только после вашего
        подтверждения.
      </p>
      {!ready ? (
        <p className="mt-8 text-sm text-muted">Проверяем вход…</p>
      ) : !signedIn ? (
        <p className="mt-8 text-sm text-muted">
          <Link href="/login" className="font-medium text-ink underline decoration-accent decoration-2 underline-offset-4">
            Войдите
          </Link>
          , чтобы добавить автомобиль.
        </p>
      ) : draft ? (
        <form onSubmit={onConfirm} className="mt-8 space-y-4">
          <p
            className={`rounded-card border px-4 py-3 text-sm ${
              draft.twoOwners
                ? "border-transparent bg-success-bg text-success-text"
                : "border-line bg-surface text-muted"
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
          {draft.documentKind === "temporary" ||
          draft.firstRegistrationDate ||
          draft.issueDate ||
          draft.validUntil ||
          draft.issuingAuthority ||
          draft.blankNumber ||
          draft.fuel ||
          draft.massNotes ? (
            <div className="space-y-4">
              <h2 className="pt-2 text-lg font-semibold">
                {draft.documentKind === "temporary" ? "Временный техпаспорт" : "Дополнительные поля бланка"}
              </h2>
              <p className="text-sm text-muted">
                В карточку сохраняются марка, модель, VIN, номер, владелец и год. Эти поля показывают, как прочитан бланк.
              </p>
              <Field
                label="B — дата первой регистрации"
                value={draft.firstRegistrationDate}
                onChange={(firstRegistrationDate) => updateDraft({ firstRegistrationDate })}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="I — дата выдачи"
                  value={draft.issueDate}
                  onChange={(issueDate) => updateDraft({ issueDate })}
                />
                <Field
                  label="H — действителен до"
                  value={draft.validUntil}
                  onChange={(validUntil) => updateDraft({ validUntil })}
                />
              </div>
              <Field
                label="Орган выдачи"
                value={draft.issuingAuthority}
                onChange={(issuingAuthority) => updateDraft({ issuingAuthority })}
              />
              <Field
                label="Серия и номер бланка"
                value={draft.blankNumber}
                onChange={(blankNumber) => updateDraft({ blankNumber })}
              />
              <Field label="Топливо" value={draft.fuel} onChange={(fuel) => updateDraft({ fuel })} />
              <Field
                label="Массовые характеристики"
                value={draft.massNotes}
                onChange={(massNotes) => updateDraft({ massNotes })}
              />
            </div>
          ) : null}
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
            <Button type="submit" disabled={pending !== null}>
              {pending === "save" ? "Сохраняем…" : "Подтвердить и сохранить"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending !== null}
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              К фотографиям
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={onRecognize} className="mt-8 space-y-4">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={`rounded-card border border-dashed px-6 py-10 text-center ${
              dragOver ? "border-accent bg-[#FFF6CC]" : "border-line bg-surface"
            }`}
          >
            <p className="text-lg font-semibold">Загрузить документы и фото</p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
              Перетащите сюда файлы или выберите их на компьютере. Нужны обе стороны техпаспорта и фото автомобиля, где виден номер.
            </p>
            <Button
              type="button"
              className="mt-5"
              onClick={() => fileInput.current?.click()}
            >
              Загрузить документы и фото
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(event) => {
                addFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
          </div>
          <ul className="grid gap-3 sm:grid-cols-3">
            {REQUIREMENTS.map((requirement) => {
              const count = items.filter((item) => item.role === requirement.role).length;
              const done = requirement.role === "registration" ? count === 2 : count >= 1;
              return (
                <li
                  key={requirement.role}
                  className={`rounded-card border px-4 py-3 ${
                    done ? "border-transparent bg-success-bg text-success-text" : "border-line bg-surface"
                  }`}
                >
                  <p className="text-sm font-semibold">{requirement.title}</p>
                  <p className={`mt-1 text-xs ${done ? "text-success-text" : "text-muted"}`}>
                    {done ? "Загружено" : requirement.hint}
                  </p>
                </li>
              );
            })}
          </ul>
          {sorting ? <p className="text-sm text-muted">Проверяем класс документа…</p> : null}
          {sideNote ? <p className="text-sm text-ink">{sideNote}</p> : null}
          {items.length > 0 ? (
            <ul className="space-y-3">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
                  <img src={item.preview} alt="" className="h-16 w-20 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.file.name}</p>
                    {item.classLabel ? <p className="text-xs text-muted">Класс документа: {item.classLabel}</p> : null}
                    <select
                      value={item.role}
                      onChange={(event) => setRole(item.id, event.target.value as UploadRole | "")}
                      className="mt-2 w-full rounded-[10px] border border-line bg-surface px-2 py-1.5 text-sm"
                    >
                      <option value="">Не определён</option>
                      <option value="registration">Техпаспорт</option>
                      <option value="car">Фото авто</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    className="text-sm text-muted underline"
                    onClick={() => removeItem(item.id)}
                  >
                    Убрать
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <label className="flex items-start gap-3 text-sm leading-6">
            <input
              type="checkbox"
              checked={rodoAccepted}
              onChange={(event) => setRodoAccepted(event.target.checked)}
              className="mt-1"
            />
            <span>
              Согласен на хранение этих данных по польскому RODO/GDPR. После согласия определим, какой файл к чему относится. Тип можно поправить вручную.
            </span>
          </label>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <Button type="submit" disabled={pending !== null || sorting || uploadIssue(items) !== null || !rodoAccepted}>
            {pending === "recognize" ? "Распознаём…" : "Распознать техпаспорт"}
          </Button>
        </form>
      )}
    </main>
  );
}
