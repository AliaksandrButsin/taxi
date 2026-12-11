const API_BASE = (
  process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000"
).replace(/\/$/, "");

export type ProfileReview = {
  id: string;
  rating: number;
  text: string;
  reviewer: string;
  createdAt: string;
};

export type ProfileCar = {
  id: string;
  make: string;
  model: string;
  year: string;
  vin: string;
  ownerName: string;
  registrationNumber: string;
  vehicleType: string;
  pesel: string;
  postalCode: string;
  city: string;
  street: string;
  building: string;
  secondOwnerName: string;
  secondPesel: string;
  secondPostalCode: string;
  secondCity: string;
  secondStreet: string;
  secondBuilding: string;
  twoOwners: boolean;
  vehicleUse: string;
  carClass: "эконом" | "регуляр" | "первый" | null;
  certificate: string;
  qrId: string | null;
  promotion: string;
  photos: Array<
    | "frontLeft"
    | "frontRight"
    | "rearLeft"
    | "rearRight"
    | "dashboard"
    | "rearSeats"
    | "front"
    | "side"
    | "rear"
    | "interior"
  >;
  photoUrls: Record<
    | "frontLeft"
    | "frontRight"
    | "rearLeft"
    | "rearRight"
    | "dashboard"
    | "rearSeats"
    | "front"
    | "side"
    | "rear"
    | "interior",
    string | null
  >;
  sourcePhotos: Array<{ id: string; url: string }>;
  catalogPhotos: Array<{ angle: string; url: string }>;
  minimalPhotos: Array<{ id: string; url: string; label: string }>;
  studioPhotos: Array<{ id: string; url: string; label: string }>;
  reviews: ProfileReview[];
};

/** VAT whitelist dates arrive as YYYY-MM-DD. The cabinet shows DD.MM.YYYY. */
export function formatVatDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return value || "—";
  }
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export type ProfileVat = {
  name: string;
  status: string;
  address: string;
  workingAddress: string;
  registrationDate: string;
  regon: string;
};

export type Profile = {
  id: string;
  email: string | null;
  kind: "individual" | "legal_entity" | null;
  fullName: string;
  firstName: string;
  lastName: string;
  pesel: string;
  birthDate: string;
  sex: string;
  peselInfo: { birthDate: string; sex: "мужской" | "женский" } | null;
  nip: string;
  companyName: string;
  vat: ProfileVat | null;
  cars: ProfileCar[];
};

export type VatLookup =
  | { found: false; nip: string }
  | {
      found: true;
      nip: string;
      name: string;
      status: string;
      address: string;
      workingAddress: string;
      registrationDate: string;
      regon: string;
    };

async function api(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...init.headers,
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new Error("Не удалось связаться с сервером автомобилей");
  }
}

async function read<T>(response: Response, fallback: string): Promise<T> {
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? fallback);
  }
  if (!payload) {
    throw new Error(fallback);
  }
  return payload;
}

export type VerificationStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";

export type VerificationFact = {
  field: string;
  label: string;
  value: string;
  source: "PASSPORT" | "ID_CARD" | "COMPANY_DOCUMENT" | "MANUAL" | "REGISTRATION" | "RESIDENCE_PERMIT" | "IDENTITY_CARD";
  status: "DRAFT" | "PENDING" | "CONFIRMED" | "REJECTED";
  comment: string;
};

export type VerificationView = {
  profileId: string;
  profileType: "INDIVIDUAL" | "LEGAL_ENTITY";
  status: VerificationStatus;
  comment: string;
  documentClass?: string;
  classLabel?: string;
  sideMessage?: string;
  facts: VerificationFact[];
};

export async function getVerification(token: string, profileId: string): Promise<VerificationView> {
  return read(
    await api(token, `/api/profile/verification?profileId=${encodeURIComponent(profileId)}`, { method: "GET" }),
    "Не удалось открыть верификацию",
  );
}

export async function recognizeVerification(
  token: string,
  body: FormData,
  signal?: AbortSignal,
  onLine?: (text: string) => void,
  path = "/api/profile/verification",
): Promise<VerificationView> {
  const response = await api(token, path, { method: "POST", body, signal });
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("ndjson")) {
    return read(response, "Не удалось прочитать документ");
  }
  if (!response.body) {
    throw new Error("Не удалось прочитать документ");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let view: VerificationView | null = null;
  let failure = "";
  const take = (line: string) => {
    if (!line.trim()) {
      return;
    }
    const event = JSON.parse(line) as { text?: string; view?: VerificationView; error?: string };
    if (event.text) {
      onLine?.(event.text);
    }
    if (event.view) {
      view = event.view;
    }
    if (event.error) {
      failure = event.error;
    }
  };
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      take(line);
    }
  }
  if (buffer.trim()) {
    take(buffer);
  }
  if (!view) {
    throw new Error(failure || "Не удалось прочитать документ");
  }
  return view;
}

export async function submitVerificationForm(token: string, body: FormData): Promise<VerificationView> {
  return read(
    await api(token, "/api/profile/verification/submit", { method: "POST", body }),
    "Не удалось отправить документ на проверку",
  );
}

export async function submitVerification(
  token: string,
  body: { profileId: string; fields: Record<string, string>; confirmed?: boolean },
): Promise<VerificationView> {
  return read(
    await api(token, "/api/profile/verification/submit", { method: "POST", body: JSON.stringify(body) }),
    "Не удалось отправить документ на проверку",
  );
}

export async function getProfile(token: string): Promise<Profile> {
  return read(await api(token, "/api/profile", { method: "GET" }), "Не удалось открыть кабинет");
}

export async function saveProfile(
  token: string,
  body: {
    kind: "individual" | "legal_entity";
    fullName: string;
    pesel: string;
    nip: string;
    companyName: string;
  },
): Promise<Profile> {
  return read(
    await api(token, "/api/profile", { method: "PATCH", body: JSON.stringify(body) }),
    "Не удалось сохранить профиль",
  );
}

export async function lookupVat(token: string, nip: string): Promise<VatLookup> {
  return read(
    await api(token, "/api/profile/vat", { method: "POST", body: JSON.stringify({ nip }) }),
    "Не удалось подтянуть данные VAT",
  );
}

export async function updateCar(
  token: string,
  id: string,
  car: ProfileCar,
): Promise<ProfileCar> {
  const body = {
    year: car.year,
    ownerName: car.ownerName,
    pesel: car.pesel,
    postalCode: car.postalCode,
    city: car.city,
    street: car.street,
    building: car.building,
    secondOwnerName: car.secondOwnerName,
    secondPesel: car.secondPesel,
    secondPostalCode: car.secondPostalCode,
    secondCity: car.secondCity,
    secondStreet: car.secondStreet,
    secondBuilding: car.secondBuilding,
    registrationNumber: car.registrationNumber,
    make: car.make,
    vehicleType: car.vehicleType,
    model: car.model,
    vin: car.vin,
    vehicleUse: car.vehicleUse,
  };
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    "Не удалось сохранить автомобиль",
  );
}

export async function deleteCar(token: string, id: string): Promise<void> {
  await read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify({ confirm: true }),
    }),
    "Не удалось удалить автомобиль",
  );
}

export async function addCarPhoto(
  token: string,
  id: string,
  slot: ProfileCar["photos"][number],
  file: File,
): Promise<ProfileCar> {
  const body = new FormData();
  body.append("slot", slot);
  body.append("photo", file);
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/photos`, {
      method: "POST",
      body,
    }),
    "Не удалось добавить фото",
  );
}

export async function deleteSourcePhoto(token: string, id: string, photoId: string): Promise<ProfileCar> {
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/sources/${encodeURIComponent(photoId)}`, {
      method: "DELETE",
    }),
    "Не удалось удалить фото",
  );
}

export async function addSourcePhotos(token: string, id: string, files: File[]): Promise<ProfileCar> {
  const body = new FormData();
  for (const file of files) {
    body.append("carPhotos", file);
  }
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/sources`, {
      method: "POST",
      body,
    }),
    "Не удалось добавить фото",
  );
}

export async function processStudioPhotos(token: string, id: string): Promise<ProfileCar> {
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/studio-photos`, {
      method: "POST",
    }),
    "Не удалось сделать студийную обработку",
  );
}

export async function processMinimalPhotos(token: string, id: string): Promise<ProfileCar> {
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/minimal-photos`, {
      method: "POST",
    }),
    "Не удалось обработать фото",
  );
}

export async function generateCatalogPhotos(token: string, id: string): Promise<ProfileCar> {
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/catalog-photos`, {
      method: "POST",
    }),
    "Не удалось сформировать фото для каталога",
  );
}

export async function deleteCarPhoto(
  token: string,
  id: string,
  slot: ProfileCar["photos"][number],
): Promise<ProfileCar> {
  return read(
    await api(token, `/api/profile/cars/${encodeURIComponent(id)}/photos/${slot}`, {
      method: "DELETE",
    }),
    "Не удалось удалить фото",
  );
}

export function carPhotoPath(id: string, slot: string): string {
  return `${API_BASE}/api/profile/cars/${encodeURIComponent(id)}/photos/${slot}`;
}

export async function deleteAccount(token: string): Promise<void> {
  await read(
    await api(token, "/api/profile", {
      method: "DELETE",
      body: JSON.stringify({ confirm: "УДАЛИТЬ" }),
    }),
    "Не удалось удалить аккаунт",
  );
}
