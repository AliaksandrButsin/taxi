import { readFile } from "fs/promises";
import { IncomingMessage, ServerResponse } from "http";
import Busboy from "busboy";
import type { CarClass } from "@prisma/client";
import {
  absoluteStoredPhoto,
  isPhotoSlot,
  photoMediaType,
  ensureRegistrationAvailable,
  catalogGallery,
  generateCatalogForCar,
  processMinimalPhotosForCar,
  processStudioPhotosForCar,
  prisma,
  removeStoredFile,
  storeSourcePhotos,
  writeSlotPhoto,
  type AuthOwner,
  type PhotoSlot,
  type PhotoUpload,
} from "./cars-http";
import { isRemotePhoto } from "./photo-storage";
import { confirmedFromFields } from "./registration-recognition";
import { CAR_PHOTO_CLASSES, screenUploads } from "./document-agent";
import { decodePesel, normalizeNip } from "./pesel";
import {
  getVerification,
  readVerificationUpload,
  recognizeStructured,
  submitUploadedVerification,
  submitVerification,
} from "./verification-http";

const VAT_SEARCH = "https://wykazpodatnikowvat.mf.gov.pl/api/search/nip";
const MAX_JSON_BYTES = 100_000;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const CLASS_LABEL: Record<CarClass, "эконом" | "регуляр" | "первый"> = {
  economy: "эконом",
  regular: "регуляр",
  first: "первый",
};

const SLOT_FIELD = {
  frontLeft: "photoFrontLeft",
  frontRight: "photoFrontRight",
  rearLeft: "photoRearLeft",
  rearRight: "photoRearRight",
  dashboard: "photoDashboard",
  rearSeats: "photoRearSeats",
  front: "photoFront",
  side: "photoSide",
  rear: "photoRear",
  interior: "photoInterior",
} as const;

const CAR_FIELDS = [
  "year",
  "ownerName",
  "pesel",
  "postalCode",
  "city",
  "street",
  "building",
  "secondOwnerName",
  "secondPesel",
  "secondPostalCode",
  "secondCity",
  "secondStreet",
  "secondBuilding",
  "registrationNumber",
  "make",
  "vehicleType",
  "model",
  "vin",
  "vehicleUse",
] as const;

export class ProfileError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type VatCard = {
  name: string;
  status: string;
  address: string;
  /** Adres stałego miejsca prowadzenia działalności. Empty when the whitelist has none. */
  workingAddress: string;
  registrationDate: string;
  regon: string;
};

export type OwnerCar = {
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
  promotion: "Не подключено";
  photos: PhotoSlot[];
  photoUrls: Record<PhotoSlot, string | null>;
  sourcePhotos: Array<{ id: string; url: string }>;
  catalogPhotos: Array<{ angle: string; url: string }>;
  minimalPhotos: Array<{ id: string; url: string; label: string }>;
  studioPhotos: Array<{ id: string; url: string; label: string }>;
  reviews: Array<{
    id: string;
    rating: number;
    text: string;
    reviewer: string;
    createdAt: string;
  }>;
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function clean(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** Registration stores a placeholder instead of a person's name. */
function personNames(fullName: string): { firstName: string; lastName: string } {
  const name = fullName.trim();
  if (name.length === 0 || name === "Физическое лицо") {
    return { firstName: "", lastName: "" };
  }
  const parts = name.split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

function text(value: string | null | undefined): string {
  return value ?? "";
}

function remotePhoto(stored: string | null): string | null {
  return isRemotePhoto(stored) ? stored : null;
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  );
}

function peselMessage(reason: "incomplete" | "date" | "checksum"): string {
  if (reason === "date") {
    return "Дата в PESEL некорректна";
  }
  if (reason === "checksum") {
    return "Контрольная цифра PESEL не сходится";
  }
  return "PESEL состоит из 11 цифр";
}

type StoredCar = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  registrationNumber: string | null;
  vehicleType: string | null;
  pesel: string | null;
  ownerPostalCode: string | null;
  ownerCity: string | null;
  ownerStreet: string | null;
  ownerBuilding: string | null;
  secondOwnerName: string | null;
  secondOwnerPesel: string | null;
  secondOwnerPostalCode: string | null;
  secondOwnerCity: string | null;
  secondOwnerStreet: string | null;
  secondOwnerBuilding: string | null;
  twoOwners: boolean;
  vehicleUse: string | null;
  carClass: CarClass | null;
  qrId: string | null;
  photoFront: string | null;
  photoSide: string | null;
  photoRear: string | null;
  photoInterior: string | null;
  photoFrontLeft: string | null;
  photoFrontRight: string | null;
  photoRearLeft: string | null;
  photoRearRight: string | null;
  photoDashboard: string | null;
  photoRearSeats: string | null;
  photoPassenger: string | null;
  photoDriver: string | null;
  sourcePhotos: Array<{ id: string; url: string }>;
  minimalPhotos: Array<{ id: string; url: string; label: string }>;
  studioPhotos: Array<{ id: string; url: string; label: string }>;
  registrationCertificatePhoto: string;
  registrationCertificateBackPhoto: string | null;
  ownerPassportPhoto: string;
  inspections: { assignedClass: CarClass; stationAddress: string }[];
  reviews: {
    id: string;
    rating: number;
    text: string;
    reviewer: string;
    createdAt: Date;
  }[];
};

function toOwnerCar(car: StoredCar): OwnerCar {
  const inspection = car.inspections[0];
  const assigned = inspection ? CLASS_LABEL[inspection.assignedClass] : null;
  return {
    id: car.id,
    make: car.make,
    model: car.model,
    year: car.year > 0 ? String(car.year) : "",
    vin: car.vin,
    ownerName: car.ownerName,
    registrationNumber: text(car.registrationNumber),
    vehicleType: text(car.vehicleType),
    pesel: text(car.pesel),
    postalCode: text(car.ownerPostalCode),
    city: text(car.ownerCity),
    street: text(car.ownerStreet),
    building: text(car.ownerBuilding),
    secondOwnerName: text(car.secondOwnerName),
    secondPesel: text(car.secondOwnerPesel),
    secondPostalCode: text(car.secondOwnerPostalCode),
    secondCity: text(car.secondOwnerCity),
    secondStreet: text(car.secondOwnerStreet),
    secondBuilding: text(car.secondOwnerBuilding),
    twoOwners: car.twoOwners,
    vehicleUse: car.vehicleUse ?? "Авто для регистрации в такси",
    carClass: car.carClass ? CLASS_LABEL[car.carClass] : null,
    certificate: inspection
      ? `Осмотр пройден, класс ${assigned}. ${inspection.stationAddress}`
      : "Ожидает осмотр",
    qrId: car.qrId,
    promotion: "Не подключено",
    photos: (Object.keys(SLOT_FIELD) as PhotoSlot[]).filter((slot) => Boolean(car[SLOT_FIELD[slot]])),
    photoUrls: {
      frontLeft: remotePhoto(car.photoFrontLeft),
      frontRight: remotePhoto(car.photoFrontRight),
      rearLeft: remotePhoto(car.photoRearLeft),
      rearRight: remotePhoto(car.photoRearRight),
      dashboard: remotePhoto(car.photoDashboard),
      rearSeats: remotePhoto(car.photoRearSeats),
      front: remotePhoto(car.photoFront),
      side: remotePhoto(car.photoSide),
      rear: remotePhoto(car.photoRear),
      interior: remotePhoto(car.photoInterior),
    },
    sourcePhotos: car.sourcePhotos.map((photo) => ({ id: photo.id, url: photo.url })),
    catalogPhotos: catalogGallery(car).flatMap((photo) =>
      photo.url ? [{ angle: photo.angle, url: photo.url }] : [],
    ),
    minimalPhotos: car.minimalPhotos.map((photo) => ({
      id: photo.id,
      url: photo.url,
      label: photo.label,
    })),
    studioPhotos: car.studioPhotos.map((photo) => ({
      id: photo.id,
      url: photo.url,
      label: photo.label,
    })),
    reviews: car.reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      text: review.text,
      reviewer: review.reviewer,
      createdAt: review.createdAt.toISOString(),
    })),
  };
}

const carInclude = {
  inspections: { orderBy: { inspectedAt: "desc" as const }, take: 1 },
  reviews: { orderBy: { createdAt: "desc" as const } },
  sourcePhotos: { orderBy: { createdAt: "asc" as const } },
  minimalPhotos: { orderBy: { sort: "asc" as const } },
  studioPhotos: { orderBy: { sort: "asc" as const } },
};

async function ownCar(ownerId: string, carId: string): Promise<StoredCar> {
  const car = await prisma.car.findUnique({ where: { id: carId }, include: carInclude });
  if (!car || car.ownerId !== ownerId) {
    throw new ProfileError("Автомобиль не найден", 404);
  }
  return car;
}

/** Fills address and registration date for cards saved before those columns existed. */
async function refreshMissingVat(ownerId: string, user: Awaited<ReturnType<typeof prisma.user.findUnique>>) {
  if (!user?.nip || !user.vatFetchedAt || user.vatRegistrationDate) {
    return user;
  }
  const nip = normalizeNip(user.nip);
  if (!nip) {
    return user;
  }
  try {
    const subject = await searchVatByNip(nip);
    if (!subject) {
      return user;
    }
    const legalProfile = await prisma.profile.findFirst({
      where: { ownerUserId: ownerId, type: "LEGAL_ENTITY" },
      select: { id: true },
    });
    return await prisma.user.update({
      where: { id: ownerId },
      data: {
        vatWorkingAddress: subject.workingAddress || null,
        vatRegistrationDate: subject.registrationDate || null,
        ...(user.kind === "individual" && legalProfile ? { kind: "legal_entity" as const } : {}),
      },
    });
  } catch {
    return user;
  }
}

export async function getProfile(owner: AuthOwner) {
  const user = await refreshMissingVat(owner.id, await prisma.user.findUnique({ where: { id: owner.id } }));
  const cars = await prisma.car.findMany({
    where: { ownerId: owner.id },
    orderBy: { createdAt: "desc" },
    include: carInclude,
  });
  const decoded = user?.pesel ? decodePesel(user.pesel) : null;
  const names = personNames(text(user?.fullName));
  const birthDate = text(user?.birthDate) || (decoded && decoded.ok ? decoded.birthDate : "");
  const sex = text(user?.sex) || (decoded && decoded.ok ? decoded.sex : "");
  return {
    id: owner.id,
    email: text(user?.email) || owner.email,
    kind: user?.kind ?? null,
    fullName: text(user?.fullName),
    firstName: names.firstName,
    lastName: names.lastName,
    pesel: text(user?.pesel),
    birthDate,
    sex,
    peselInfo: decoded && decoded.ok ? { birthDate: decoded.birthDate, sex: decoded.sex } : null,
    nip: text(user?.nip),
    companyName: text(user?.companyName),
    vat:
      user?.vatFetchedAt === null || user?.vatFetchedAt === undefined
        ? null
        : {
            name: text(user.vatName),
            status: text(user.vatStatus),
            address: text(user.vatAddress),
            workingAddress: text(user.vatWorkingAddress),
            registrationDate: text(user.vatRegistrationDate),
            regon: text(user.vatRegon),
          },
    cars: cars.map(toOwnerCar),
  };
}

function requireString(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== "string") {
    throw new ProfileError("Некорректные данные", 400);
  }
  return value;
}

export async function saveProfile(owner: AuthOwner, body: Record<string, unknown>) {
  const kind = requireString(body, "kind");
  if (kind !== "individual" && kind !== "legal_entity") {
    throw new ProfileError("Выберите тип: физлицо или юрлицо", 400);
  }
  const peselInput = clean(requireString(body, "pesel"));
  let pesel: string | null = null;
  if (peselInput) {
    const decoded = decodePesel(peselInput);
    if (!decoded.ok) {
      throw new ProfileError(peselMessage(decoded.reason), 400);
    }
    pesel = peselInput.replace(/\D/g, "");
  }
  const nipInput = clean(requireString(body, "nip"));
  const nip = nipInput ? normalizeNip(nipInput) : null;
  if (nipInput && !nip) {
    throw new ProfileError("NIP некорректный", 400);
  }
  const data = {
    kind: kind as "individual" | "legal_entity",
    fullName: clean(requireString(body, "fullName")) || null,
    companyName: clean(requireString(body, "companyName")) || null,
    pesel,
    nip,
  };
  const existing = await prisma.user.findUnique({ where: { id: owner.id } });
  if (!existing) {
    const created = {
      id: owner.id,
      roles: kind === "individual" ? ["owner"] : [],
      ...data,
    };
    try {
      await prisma.user.create({
        data: owner.email ? { ...created, email: owner.email } : created,
      });
    } catch (error) {
      if (!isUniqueConflict(error)) {
        throw error;
      }
      await prisma.user.create({ data: created });
    }
  } else {
    await prisma.user.update({ where: { id: owner.id }, data });
  }
  return getProfile(owner);
}

function warsawDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function parseVatSubject(payload: unknown): VatCard | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const subject = (payload as { result?: { subject?: unknown } }).result?.subject;
  if (!subject || typeof subject !== "object") {
    return null;
  }
  const row = subject as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) {
    return null;
  }
  return {
    name,
    status: typeof row.statusVat === "string" ? row.statusVat : "",
    address: typeof row.residenceAddress === "string" ? row.residenceAddress.trim() : "",
    workingAddress: typeof row.workingAddress === "string" ? row.workingAddress.trim() : "",
    registrationDate: typeof row.registrationLegalDate === "string" ? row.registrationLegalDate.trim() : "",
    regon: typeof row.regon === "string" ? row.regon : "",
  };
}

/** Looks up one NIP in the Ministry of Finance whitelist. The NIP must already be normalized. */
export async function searchVatByNip(nip: string): Promise<VatCard | null> {
  const url = `${VAT_SEARCH}/${nip}?date=${warsawDate()}`;
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ProfileError("Белый список VAT не ответил", 502);
  }
  if (!response.ok) {
    throw new ProfileError("Белый список VAT не ответил", 502);
  }
  return parseVatSubject(await response.json().catch(() => null));
}

/** Public check used by the registration form before an account exists. */
export async function previewVat(rawNip: string) {
  const nip = normalizeNip(rawNip);
  if (!nip) {
    throw new ProfileError("NIP некорректный", 400);
  }
  const subject = await searchVatByNip(nip);
  if (!subject) {
    return { found: false as const, nip };
  }
  return { found: true as const, nip, ...subject };
}

export async function lookupVat(owner: AuthOwner, rawNip: string) {
  const nip = normalizeNip(rawNip);
  if (!nip) {
    throw new ProfileError("NIP некорректный", 400);
  }
  const user = await prisma.user.findUnique({ where: { id: owner.id } });
  if (!user || user.kind !== "legal_entity") {
    throw new ProfileError("Подтягивание данных VAT доступно для юрлица", 400);
  }
  const subject = await searchVatByNip(nip);
  if (!subject) {
    return { found: false as const, nip };
  }
  await prisma.user.update({
    where: { id: owner.id },
    data: {
      nip,
      companyName: subject.name,
      vatName: subject.name,
      vatStatus: subject.status,
      vatAddress: subject.address,
      vatWorkingAddress: subject.workingAddress || null,
      vatRegistrationDate: subject.registrationDate || null,
      vatRegon: subject.regon,
      vatFetchedAt: new Date(),
    },
  });
  return { found: true as const, nip, ...subject };
}

export async function updateOwnCar(ownerId: string, carId: string, body: Record<string, unknown>) {
  await ownCar(ownerId, carId);
  const fields: Record<string, string> = {};
  for (const name of CAR_FIELDS) {
    fields[name] = requireString(body, name);
  }
  const confirmed = confirmedFromFields(fields);
  await ensureRegistrationAvailable(confirmed.registrationNumber, carId);
  await prisma.car.update({
    where: { id: carId },
    data: {
      make: confirmed.make,
      model: confirmed.model,
      year: confirmed.year,
      vin: confirmed.vin,
      ownerName: confirmed.ownerName,
      registrationNumber: confirmed.registrationNumber,
      vehicleType: confirmed.vehicleType,
      pesel: confirmed.pesel,
      ownerPostalCode: confirmed.ownerPostalCode,
      ownerCity: confirmed.ownerCity,
      ownerStreet: confirmed.ownerStreet,
      ownerBuilding: confirmed.ownerBuilding,
      secondOwnerName: confirmed.secondOwnerName,
      secondOwnerPesel: confirmed.secondOwnerPesel,
      secondOwnerPostalCode: confirmed.secondOwnerPostalCode,
      secondOwnerCity: confirmed.secondOwnerCity,
      secondOwnerStreet: confirmed.secondOwnerStreet,
      secondOwnerBuilding: confirmed.secondOwnerBuilding,
      twoOwners: confirmed.twoOwners,
      vehicleUse: confirmed.vehicleUse,
      qrId: confirmed.registrationNumber,
      confirmedByUser: true,
    },
  });
  return toOwnerCar(await ownCar(ownerId, carId));
}

function storedFiles(car: StoredCar): Array<string | null> {
  return [
    car.registrationCertificatePhoto,
    car.registrationCertificateBackPhoto,
    car.ownerPassportPhoto,
    car.photoFront,
    car.photoSide,
    car.photoRear,
    car.photoInterior,
    car.photoFrontLeft,
    car.photoFrontRight,
    car.photoRearLeft,
    car.photoRearRight,
    car.photoDashboard,
    car.photoRearSeats,
    car.photoPassenger,
    car.photoDriver,
    ...car.sourcePhotos.map((photo) => photo.url),
    ...car.minimalPhotos.map((photo) => photo.url),
    ...car.studioPhotos.map((photo) => photo.url),
  ];
}

export async function deleteOwnCar(
  ownerId: string,
  carId: string,
  accessToken: string,
): Promise<void> {
  const car = await ownCar(ownerId, carId);
  const files = storedFiles(car);
  await prisma.$transaction(async (tx) => {
    await tx.review.deleteMany({ where: { carId } });
    await tx.inspection.deleteMany({ where: { carId } });
    await tx.car.delete({ where: { id: carId } });
  });
  await Promise.all(files.map((file) => removeStoredFile(file, accessToken).catch(() => undefined)));
}

export async function addCarPhoto(
  ownerId: string,
  carId: string,
  slot: PhotoSlot,
  bytes: Buffer,
  accessToken: string,
) {
  const car = await ownCar(ownerId, carId);
  const mediaType = photoMediaType(bytes);
  if (!mediaType) {
    throw new ProfileError("неопределенный формат", 422);
  }
  await screenUploads([{ bytes, mediaType }], CAR_PHOTO_CLASSES);
  const previous = car[SLOT_FIELD[slot]];
  const stored = await writeSlotPhoto(carId, slot, bytes);
  await prisma.car.update({
    where: { id: carId },
    data: { [SLOT_FIELD[slot]]: stored },
  });
  if (previous && previous !== stored) {
    await removeStoredFile(previous, accessToken).catch(() => undefined);
  }
  return toOwnerCar(await ownCar(ownerId, carId));
}

export async function deleteCarPhoto(
  ownerId: string,
  carId: string,
  slot: PhotoSlot,
  accessToken: string,
) {
  const car = await ownCar(ownerId, carId);
  const previous = car[SLOT_FIELD[slot]];
  await prisma.car.update({
    where: { id: carId },
    data: { [SLOT_FIELD[slot]]: null },
  });
  await removeStoredFile(previous, accessToken).catch(() => undefined);
  return toOwnerCar(await ownCar(ownerId, carId));
}

export async function readCarPhoto(
  ownerId: string,
  carId: string,
  slot: string,
): Promise<{ bytes: Buffer; type: string }> {
  if (!isPhotoSlot(slot)) {
    throw new ProfileError("Неизвестный ракурс", 400);
  }
  const car = await ownCar(ownerId, carId);
  const stored = car[SLOT_FIELD[slot]];
  if (!stored || isRemotePhoto(stored)) {
    throw new ProfileError("Фото нет", 404);
  }
  const bytes = await readFile(absoluteStoredPhoto(stored));
  return { bytes, type: photoMediaType(bytes) ?? "application/octet-stream" };
}

/** Removes the Supabase login. Sessions and identities cascade from auth.users. */
async function deleteAuthUser(userId: string, token: string): Promise<void> {
  try {
    const removed = await prisma.$executeRaw`
      DELETE FROM auth.users WHERE id = CAST(${userId} AS uuid)
    `;
    if (removed > 0) {
      return;
    }
  } catch {
    // The Auth API below is the fallback when the database role cannot delete the login.
  }
  const url = process.env.SUPABASE_URL;
  const apiKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !apiKey) {
    throw new ProfileError("Не удалось отключить вход. Аккаунт не удалён.", 502);
  }
  const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/user`, {
    method: "DELETE",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
    },
  });
  if (response.ok || response.status === 404) {
    return;
  }
  throw new ProfileError("Не удалось отключить вход. Аккаунт не удалён.", 502);
}

export async function deleteAccount(owner: AuthOwner, token: string, confirm: string): Promise<void> {
  if (confirm !== "УДАЛИТЬ") {
    throw new ProfileError("Введите УДАЛИТЬ, чтобы удалить аккаунт", 400);
  }
  await deleteAuthUser(owner.id, token);
  const ownedProfiles = await prisma.profile.findMany({
    where: { ownerUserId: owner.id },
    select: { id: true },
  });
  const profileIds = ownedProfiles.map((profile) => profile.id);
  const cars = await prisma.car.findMany({
    where: {
      OR: [
        { ownerId: owner.id },
        ...(profileIds.length > 0 ? [{ ownerProfileId: { in: profileIds } }] : []),
      ],
    },
    include: carInclude,
  });
  const files = cars.flatMap((car) => storedFiles(car));
  await prisma.$transaction(async (tx) => {
    const ids = cars.map((car) => car.id);
    if (ids.length > 0) {
      await tx.review.deleteMany({ where: { carId: { in: ids } } });
      await tx.inspection.deleteMany({ where: { carId: { in: ids } } });
      await tx.car.deleteMany({ where: { id: { in: ids } } });
    }
    await tx.inspection.updateMany({
      where: { serviceUserId: owner.id },
      data: { serviceUserId: null },
    });
    if (profileIds.length > 0) {
      await tx.profile.deleteMany({ where: { id: { in: profileIds } } });
    }
    await tx.profileMember.deleteMany({ where: { userId: owner.id } });
    await tx.user.deleteMany({ where: { id: owner.id } });
  });
  await Promise.all(files.map((file) => removeStoredFile(file, token).catch(() => undefined)));
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        reject(new ProfileError("Слишком большой запрос", 413));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > MAX_JSON_BYTES) {
        return;
      }
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new ProfileError("Некорректные данные", 400));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new ProfileError("Некорректные данные", 400));
      }
    });
    req.on("error", () => reject(new ProfileError("Не удалось прочитать запрос", 400)));
  });
}

function readPhoto(req: IncomingMessage): Promise<{ slot: PhotoSlot; bytes: Buffer }> {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return Promise.reject(new ProfileError("Ожидается фото", 415));
  }
  return new Promise((resolve, reject) => {
    const parser = Busboy({
      headers: req.headers,
      limits: { files: 1, fileSize: MAX_PHOTO_BYTES, fields: 4, fieldSize: 40 },
    });
    let slot = "";
    let bytes: Buffer[] | null = null;
    let truncated = false;
    let failed: ProfileError | null = null;
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error instanceof Error ? error : new ProfileError("Не удалось прочитать фото", 400));
    };
    parser.on("field", (name, value) => {
      if (name === "slot") {
        slot = value;
      }
    });
    parser.on("file", (name, stream) => {
      if (name !== "photo" || bytes) {
        stream.resume();
        failed = new ProfileError("Нужно одно фото", 400);
        return;
      }
      const chunks: Buffer[] = [];
      bytes = chunks;
      stream.on("limit", () => {
        truncated = true;
      });
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    });
    parser.on("error", (error: unknown) => fail(error));
    parser.on("close", () => {
      if (failed) {
        fail(failed);
        return;
      }
      if (truncated) {
        fail(new ProfileError("Фото должно быть не больше 5 МБ", 413));
        return;
      }
      if (!isPhotoSlot(slot) || !bytes) {
        fail(new ProfileError("Выберите ракурс и фото", 400));
        return;
      }
      if (settled) {
        return;
      }
      settled = true;
      resolve({ slot, bytes: Buffer.concat(bytes) });
    });
    req.pipe(parser);
  });
}

function readSourcePhotos(req: IncomingMessage): Promise<PhotoUpload[]> {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return Promise.reject(new ProfileError("Ожидается фото", 415));
  }
  return new Promise((resolve, reject) => {
    const parser = Busboy({
      headers: req.headers,
      limits: { files: 12, fileSize: MAX_PHOTO_BYTES, fields: 2, fieldSize: 40 },
    });
    const files: Buffer[][] = [];
    let truncated = false;
    let failed: ProfileError | null = null;
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error instanceof Error ? error : new ProfileError("Не удалось прочитать фото", 400));
    };
    parser.on("file", (name, stream) => {
      if (name !== "carPhotos") {
        stream.resume();
        failed = new ProfileError("Нужны фото автомобиля", 400);
        return;
      }
      const chunks: Buffer[] = [];
      files.push(chunks);
      stream.on("limit", () => {
        truncated = true;
      });
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    });
    parser.on("error", (error: unknown) => fail(error));
    parser.on("close", () => {
      if (failed) {
        fail(failed);
        return;
      }
      if (truncated) {
        fail(new ProfileError("Фото должно быть не больше 5 МБ", 413));
        return;
      }
      if (files.length === 0) {
        fail(new ProfileError("Добавьте хотя бы одно фото автомобиля", 400));
        return;
      }
      if (settled) {
        return;
      }
      settled = true;
      resolve(files.map((chunks) => ({ bytes: Buffer.concat(chunks) })));
    });
    req.pipe(parser);
  });
}

export async function addSourcePhotos(
  ownerId: string,
  carId: string,
  photos: PhotoUpload[],
  accessToken: string,
) {
  const car = await ownCar(ownerId, carId);
  const vision = photos.map((photo) => {
    const mediaType = photoMediaType(photo.bytes);
    if (!mediaType) {
      throw new ProfileError("неопределенный формат", 422);
    }
    return { bytes: photo.bytes, mediaType };
  });
  await screenUploads(vision, CAR_PHOTO_CLASSES);
  await storeSourcePhotos(car.id, car.ownerId, photos, accessToken);
  return toOwnerCar(await ownCar(ownerId, carId));
}

export async function removeSourcePhoto(
  ownerId: string,
  carId: string,
  photoId: string,
  accessToken: string,
) {
  const car = await ownCar(ownerId, carId);
  const photo = car.sourcePhotos.find((item) => item.id === photoId);
  if (!photo) {
    throw new ProfileError("Фото не найдено", 404);
  }
  await prisma.carSourcePhoto.delete({ where: { id: photoId } });
  await removeStoredFile(photo.url, accessToken).catch(() => undefined);
  return toOwnerCar(await ownCar(ownerId, carId));
}

export async function makeCatalogPhotos(ownerId: string, carId: string, accessToken: string) {
  try {
    await generateCatalogForCar(ownerId, carId, accessToken);
  } catch (error) {
    if (error instanceof ProfileError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "Не удалось сформировать фото для каталога";
    const status = error instanceof Error && "status" in error ? Number((error as { status: number }).status) : 502;
    throw new ProfileError(message, Number.isInteger(status) ? status : 502);
  }
  return toOwnerCar(await ownCar(ownerId, carId));
}

export async function makeMinimalPhotos(ownerId: string, carId: string, accessToken: string) {
  try {
    await processMinimalPhotosForCar(ownerId, carId, accessToken);
  } catch (error) {
    if (error instanceof ProfileError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "Не удалось обработать фото";
    const status = error instanceof Error && "status" in error ? Number((error as { status: number }).status) : 502;
    throw new ProfileError(message, Number.isInteger(status) ? status : 502);
  }
  return toOwnerCar(await ownCar(ownerId, carId));
}

export async function makeStudioPhotos(ownerId: string, carId: string, accessToken: string) {
  try {
    await processStudioPhotosForCar(ownerId, carId, accessToken);
  } catch (error) {
    if (error instanceof ProfileError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "Не удалось сделать студийную обработку";
    const status = error instanceof Error && "status" in error ? Number((error as { status: number }).status) : 502;
    throw new ProfileError(message, Number.isInteger(status) ? status : 502);
  }
  return toOwnerCar(await ownCar(ownerId, carId));
}

type ProfileRoute =
  | { name: "profile" }
  | { name: "vat" }
  | { name: "verification" }
  | { name: "verificationStructured" }
  | { name: "verificationSubmit" }
  | { name: "car"; id: string }
  | { name: "photos"; id: string }
  | { name: "photo"; id: string; slot: string }
  | { name: "sources"; id: string }
  | { name: "source"; id: string; photoId: string }
  | { name: "catalogPhotos"; id: string }
  | { name: "minimalPhotos"; id: string }
  | { name: "studioPhotos"; id: string };

function matchProfile(pathname: string): ProfileRoute | null {
  if (pathname === "/api/profile") {
    return { name: "profile" };
  }
  if (pathname === "/api/profile/vat") {
    return { name: "vat" };
  }
  if (pathname === "/api/profile/verification/structured") {
    return { name: "verificationStructured" };
  }
  if (pathname === "/api/profile/verification") {
    return { name: "verification" };
  }
  if (pathname === "/api/profile/verification/submit") {
    return { name: "verificationSubmit" };
  }
  const photo = /^\/api\/profile\/cars\/([^/]+)\/photos\/([^/]+)$/.exec(pathname);
  if (photo) {
    return {
      name: "photo",
      id: decodeURIComponent(photo[1]),
      slot: decodeURIComponent(photo[2]),
    };
  }
  const source = /^\/api\/profile\/cars\/([^/]+)\/sources\/([^/]+)$/.exec(pathname);
  if (source) {
    return {
      name: "source",
      id: decodeURIComponent(source[1]),
      photoId: decodeURIComponent(source[2]),
    };
  }
  const sources = /^\/api\/profile\/cars\/([^/]+)\/sources$/.exec(pathname);
  if (sources) {
    return { name: "sources", id: decodeURIComponent(sources[1]) };
  }
  const catalogPhotos = /^\/api\/profile\/cars\/([^/]+)\/catalog-photos$/.exec(pathname);
  if (catalogPhotos) {
    return { name: "catalogPhotos", id: decodeURIComponent(catalogPhotos[1]) };
  }
  const minimalPhotos = /^\/api\/profile\/cars\/([^/]+)\/minimal-photos$/.exec(pathname);
  if (minimalPhotos) {
    return { name: "minimalPhotos", id: decodeURIComponent(minimalPhotos[1]) };
  }
  const studioPhotos = /^\/api\/profile\/cars\/([^/]+)\/studio-photos$/.exec(pathname);
  if (studioPhotos) {
    return { name: "studioPhotos", id: decodeURIComponent(studioPhotos[1]) };
  }
  const photos = /^\/api\/profile\/cars\/([^/]+)\/photos$/.exec(pathname);
  if (photos) {
    return { name: "photos", id: decodeURIComponent(photos[1]) };
  }
  const car = /^\/api\/profile\/cars\/([^/]+)$/.exec(pathname);
  if (car) {
    return { name: "car", id: decodeURIComponent(car[1]) };
  }
  return null;
}

export async function dispatchProfile(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  owner: AuthOwner,
  token: string,
): Promise<void> {
  const route = matchProfile(pathname);
  if (!route) {
    req.resume();
    sendJson(res, 404, { error: "Не найдено" });
    return;
  }
  if (route.name === "profile" && req.method === "GET") {
    sendJson(res, 200, await getProfile(owner));
    return;
  }
  if (route.name === "profile" && req.method === "PATCH") {
    sendJson(res, 200, await saveProfile(owner, await readJson(req)));
    return;
  }
  if (route.name === "profile" && req.method === "DELETE") {
    const body = await readJson(req);
    await deleteAccount(owner, token, typeof body.confirm === "string" ? body.confirm : "");
    sendJson(res, 200, { deleted: true });
    return;
  }
  if (route.name === "verification" && req.method === "GET") {
    const profileId = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("profileId") ?? "";
    sendJson(res, 200, await getVerification(owner, profileId));
    return;
  }
  if (route.name === "verificationStructured" && req.method === "POST") {
    const upload = await readVerificationUpload(req);
    const scan = new AbortController();
    const stopScan = (why: string) => {
      if (!scan.signal.aborted) {
        scan.abort(new Error(why));
      }
    };
    req.on("aborted", () =>
      stopScan("Соединение с браузером прервалось до ответа модели. Если нажата «Остановить» или страница обновлена, сканирование на этом заканчивается."),
    );
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });
    let reported = false;
    const progress = (text: string) => {
      if (text.includes("Результат:")) {
        reported = true;
      }
      res.write(`${JSON.stringify({ text })}\n`);
    };
    try {
      const view = await recognizeStructured(owner, upload.profileId, upload.files, scan.signal, progress);
      progress("Показ данных завершён. Результат: проверьте таблицу и подтвердите графы.");
      res.write(`${JSON.stringify({ view })}\n`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Не удалось прочитать документ";
      if (!reported) {
        progress(`Результат: ${message}.`);
      }
      res.write(`${JSON.stringify({ error: message })}\n`);
    } finally {
      res.end();
    }
    return;
  }
  if (route.name === "verificationSubmit" && req.method === "POST") {
    const contentType = req.headers["content-type"] ?? "";
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      const upload = await readVerificationUpload(req);
      const buffers = upload.files.length > 0 ? upload.files : [upload.front, upload.back].filter((item): item is Buffer => Boolean(item));
      sendJson(
        res,
        200,
        await submitUploadedVerification(owner, {
          profileId: upload.profileId,
          documentClass: upload.documentClass,
          confirmed: upload.confirmed,
          fields: upload.fields,
          extracted: upload.extracted,
          files: buffers,
        }),
      );
      return;
    }
    const body = await readJson(req);
    sendJson(res, 200, await submitVerification(owner, body));
    return;
  }
  if (route.name === "vat" && req.method === "POST") {
    const body = await readJson(req);
    sendJson(res, 200, await lookupVat(owner, typeof body.nip === "string" ? body.nip : ""));
    return;
  }
  if (route.name === "car" && req.method === "PATCH") {
    sendJson(res, 200, await updateOwnCar(owner.id, route.id, await readJson(req)));
    return;
  }
  if (route.name === "car" && req.method === "DELETE") {
    const body = await readJson(req);
    if (body.confirm !== true) {
      throw new ProfileError("Подтвердите удаление автомобиля", 400);
    }
    await deleteOwnCar(owner.id, route.id, token);
    sendJson(res, 200, { deleted: true });
    return;
  }
  if (route.name === "sources" && req.method === "POST") {
    const photos = await readSourcePhotos(req);
    sendJson(res, 200, await addSourcePhotos(owner.id, route.id, photos, token));
    return;
  }
  if (route.name === "source" && req.method === "DELETE") {
    req.resume();
    sendJson(res, 200, await removeSourcePhoto(owner.id, route.id, route.photoId, token));
    return;
  }
  if (route.name === "catalogPhotos" && req.method === "POST") {
    req.resume();
    sendJson(res, 200, await makeCatalogPhotos(owner.id, route.id, token));
    return;
  }
  if (route.name === "minimalPhotos" && req.method === "POST") {
    req.resume();
    sendJson(res, 200, await makeMinimalPhotos(owner.id, route.id, token));
    return;
  }
  if (route.name === "studioPhotos" && req.method === "POST") {
    req.resume();
    sendJson(res, 200, await makeStudioPhotos(owner.id, route.id, token));
    return;
  }
  if (route.name === "photos" && req.method === "POST") {
    const upload = await readPhoto(req);
    sendJson(res, 200, await addCarPhoto(owner.id, route.id, upload.slot, upload.bytes, token));
    return;
  }
  if (route.name === "photo" && req.method === "GET") {
    const file = await readCarPhoto(owner.id, route.id, route.slot);
    res.writeHead(200, {
      "Content-Type": file.type,
      "Cache-Control": "private, no-store",
    });
    res.end(file.bytes);
    return;
  }
  if (route.name === "photo" && req.method === "DELETE") {
    if (!isPhotoSlot(route.slot)) {
      throw new ProfileError("Неизвестный ракурс", 400);
    }
    sendJson(res, 200, await deleteCarPhoto(owner.id, route.id, route.slot, token));
    return;
  }
  req.resume();
  sendJson(res, 405, { error: "Метод не поддерживается" });
}
