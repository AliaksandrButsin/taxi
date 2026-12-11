import {
  completeDraft,
  isRegistrationDraft,
  type RegistrationDraft,
} from "@/lib/registration";

const CARS_API_BASE = (
  process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000"
).replace(/\/$/, "");

export type CreatedCar = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  registrationCertificatePhoto: string;
  ownerPassportPhoto: string;
  photoFront: string | null;
  photoWarning?: string;
};

export async function createCar(token: string, form: FormData): Promise<CreatedCar> {
  const response = await postForm(token, "/api/cars", form);
  const payload = (await response.json().catch(() => null)) as
    | (CreatedCar & { error?: string })
    | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? "Не удалось сохранить автомобиль");
  }
  if (!payload || typeof payload.id !== "string") {
    throw new Error("Сервер не вернул автомобиль");
  }
  return payload;
}

async function postForm(token: string, path: string, form: FormData): Promise<Response> {
  try {
    return await fetch(`${CARS_API_BASE}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  } catch {
    throw new Error("Не удалось связаться с сервером автомобилей");
  }
}

export type UploadKind = "registration" | "identity" | "car" | "unknown";

export type ClassifiedUploads = {
  kinds: UploadKind[];
  labels: string[];
  sideMessage: string;
};

export async function classifyUploads(token: string, form: FormData): Promise<ClassifiedUploads> {
  const response = await postForm(token, "/api/cars/classify", form);
  const payload = (await response.json().catch(() => null)) as
    | { kinds?: unknown; labels?: unknown; sideMessage?: unknown; error?: string }
    | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? "Не удалось определить типы файлов");
  }
  if (!payload || !Array.isArray(payload.kinds)) {
    throw new Error("Сервер не вернул типы файлов");
  }
  const kinds = payload.kinds.map((kind) =>
    kind === "registration" || kind === "identity" || kind === "car" ? kind : "unknown",
  );
  const labels = Array.isArray(payload.labels) ? payload.labels.filter((label): label is string => typeof label === "string") : [];
  return { kinds, labels, sideMessage: typeof payload.sideMessage === "string" ? payload.sideMessage : "" };
}

export async function recognizeRegistration(
  token: string,
  form: FormData,
): Promise<RegistrationDraft> {
  const response = await postForm(token, "/api/cars/recognize", form);
  const payload = (await response.json().catch(() => null)) as
    | (Partial<RegistrationDraft> & { error?: string })
    | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? "Не удалось распознать техпаспорт");
  }
  if (!isRegistrationDraft(payload)) {
    throw new Error("Сервер не вернул данные техпаспорта");
  }
  return completeDraft(payload);
}
