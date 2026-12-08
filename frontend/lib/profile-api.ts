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

export type ProfileVat = {
  name: string;
  status: string;
  address: string;
  regon: string;
};

export type Profile = {
  id: string;
  email: string | null;
  kind: "individual" | "legal_entity" | null;
  fullName: string;
  pesel: string;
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
  } catch {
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
