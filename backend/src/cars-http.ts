import { randomBytes } from "crypto";
import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import { PrismaClient, type CarClass } from "@prisma/client";
import {
  CarImageError,
  classifyCarPhotos,
  classifyMinimalPhotos,
  editCatalogPhoto,
  exteriorPrompt,
  interiorPrompt,
  minimalDamagePrompt,
  minimalExteriorPrompt,
  minimalInteriorPrompt,
  minimalWork,
  studioExteriorIndexes,
  studioPrompt,
  pickBest,
  type CatalogViewId,
} from "./car-images";
import { loadEnvFile } from "./load-env";
import { deleteRemotePhoto, isRemotePhoto, uploadCatalogPhoto } from "./photo-storage";
import type { ConfirmedRegistration } from "./registration-recognition";

loadEnvFile(path.join(__dirname, "..", ".env"));

export const prisma = new PrismaClient();

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class CarUploadError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type AuthOwner = {
  id: string;
  email: string | null;
};

export type PhotoUpload = {
  bytes: Buffer;
};

export type CarUpload = {
  registrationFront: PhotoUpload;
  registrationBack: PhotoUpload;
  ownerPassport?: PhotoUpload;
  passportPhotoUrl?: string;
  carPhotos: PhotoUpload[];
  rodoAccepted: boolean;
  registration: ConfirmedRegistration;
};

type ImageKind = "jpg" | "png" | "webp";

function uploadsRoot(): string {
  return path.join(__dirname, "..", "uploads");
}

export function photoMediaType(
  bytes: Buffer,
): "image/jpeg" | "image/png" | "image/webp" | null {
  const kind = imageKind(bytes);
  if (kind === "jpg") {
    return "image/jpeg";
  }
  if (kind === "png") {
    return "image/png";
  }
  if (kind === "webp") {
    return "image/webp";
  }
  return null;
}

function imageKind(bytes: Buffer): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  );
}

async function ensureOwner(owner: AuthOwner): Promise<void> {
  if (!UUID.test(owner.id)) {
    throw new CarUploadError("Сессия недействительна", 401);
  }
  const existing = await prisma.user.findUnique({ where: { id: owner.id } });
  if (!existing) {
    const data = {
      id: owner.id,
      kind: "individual" as const,
      roles: ["owner"],
    };
    try {
      await prisma.user.create({
        data: owner.email ? { ...data, email: owner.email } : data,
      });
    } catch (error) {
      if (!isUniqueConflict(error)) {
        throw error;
      }
      await prisma.user.create({ data });
    }
    return;
  }
  if (!existing.roles.includes("owner")) {
    await prisma.user.update({
      where: { id: owner.id },
      data: { roles: [...existing.roles, "owner"] },
    });
  }
}

async function storePhoto(dir: string, name: string, bytes: Buffer): Promise<string> {
  const kind = imageKind(bytes);
  if (!kind) {
    throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
  }
  const filename = `${name}.${kind}`;
  await writeFile(path.join(dir, filename), bytes);
  return filename;
}

const CLASS_LABEL: Record<CarClass, "эконом" | "регуляр" | "первый"> = {
  economy: "эконом",
  regular: "регуляр",
  first: "первый",
};

const GALLERY = [
  { angle: "спереди-справа", column: "photoFrontRight" },
  { angle: "спереди-слева", column: "photoFrontLeft" },
  { angle: "сзади-справа", column: "photoRearRight" },
  { angle: "сзади-слева", column: "photoRearLeft" },
  { angle: "салон для пассажиров", column: "photoPassenger" },
  { angle: "салон для водителя", column: "photoDriver" },
] as const;

const VIEW_COLUMN: Record<CatalogViewId, (typeof GALLERY)[number]["column"]> = {
  frontRight: "photoFrontRight",
  frontLeft: "photoFrontLeft",
  rearRight: "photoRearRight",
  rearLeft: "photoRearLeft",
  passenger: "photoPassenger",
  driver: "photoDriver",
};

export const MAX_SOURCE_PHOTOS = 12;

const LEGACY_GALLERY = [
  { angle: "спереди", column: "photoFront" },
  { angle: "сбоку", column: "photoSide" },
  { angle: "сзади", column: "photoRear" },
  { angle: "салон", column: "photoInterior" },
] as const;

type CatalogCar = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  carClass: "эконом" | "регуляр" | "первый" | null;
  certificate: string;
  qrId: string | null;
  registrationNumber: string | null;
  reviewCount: number;
  vehicleUse: string | null;
  vehicleType: string | null;
  coverUrl: string | null;
};

type PublicReview = {
  id: string;
  carId: string;
  qrId: string;
  rating: number;
  text: string;
  reviewer: string;
};

const catalogInclude = {
  inspections: { orderBy: { inspectedAt: "desc" as const }, take: 1 },
  _count: { select: { reviews: true } },
};

type CatalogRow = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  carClass: CarClass | null;
  qrId: string | null;
  registrationNumber: string | null;
  vehicleUse: string | null;
  vehicleType: string | null;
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
  inspections: { assignedClass: CarClass; stationAddress: string }[];
  _count: { reviews: number };
};

type GalleryCar = {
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
};

export function catalogGallery(car: GalleryCar): Array<{ angle: string; url: string | null }> {
  const current = GALLERY.flatMap((item) => {
    const stored = car[item.column];
    return isRemotePhoto(stored) ? [{ angle: item.angle, url: stored }] : [];
  });
  if (current.length > 0) {
    return current;
  }
  return LEGACY_GALLERY.flatMap((item) => {
    const stored = car[item.column];
    return isRemotePhoto(stored) ? [{ angle: item.angle, url: stored }] : [];
  });
}

function toCatalogCar(car: CatalogRow): CatalogCar {
  const inspection = car.inspections[0];
  return {
    id: car.id,
    ownerId: car.ownerId,
    make: car.make,
    model: car.model,
    year: car.year,
    vin: car.vin,
    ownerName: car.ownerName,
    carClass: car.carClass ? CLASS_LABEL[car.carClass] : null,
    certificate: inspection
      ? `Осмотр пройден, класс ${CLASS_LABEL[inspection.assignedClass]}. ${inspection.stationAddress}`
      : "Ожидает осмотр",
    qrId: car.qrId,
    registrationNumber: car.registrationNumber,
    reviewCount: car._count.reviews,
    vehicleUse: car.vehicleUse,
    vehicleType: car.vehicleType,
    coverUrl: catalogGallery(car).find((photo) => photo.url)?.url ?? null,
  };
}

/** Public catalog rows from Supabase. Document photos stay on the server. */
export async function listPublicCars(): Promise<CatalogCar[]> {
  const cars = await prisma.car.findMany({
    orderBy: { createdAt: "desc" },
    include: catalogInclude,
  });
  return cars.map(toCatalogCar);
}

export async function getPublicCar(id: string): Promise<
  | (CatalogCar & {
      photos: Array<{ angle: string; url: string | null }>;
      reviews: PublicReview[];
    })
  | null
> {
  const car = await prisma.car.findUnique({
    where: { id },
    include: {
      ...catalogInclude,
      reviews: { orderBy: { createdAt: "desc" } },
      minimalPhotos: { orderBy: { sort: "asc" } },
      studioPhotos: { orderBy: { sort: "asc" } },
    },
  });
  if (!car) {
    return null;
  }
  const minimal = car.minimalPhotos.flatMap((photo) =>
    isRemotePhoto(photo.url) ? [{ angle: photo.label, url: photo.url }] : [],
  );
  const studio = car.studioPhotos.flatMap((photo) =>
    isRemotePhoto(photo.url) ? [{ angle: photo.label, url: photo.url }] : [],
  );
  return {
    ...toCatalogCar(car),
    photos: [...catalogGallery(car), ...minimal, ...studio],
    reviews: car.reviews.map(toPublicReview),
  };
}

export async function listPublicReviews(id: string): Promise<PublicReview[] | null> {
  const car = await prisma.car.findUnique({
    where: { id },
    select: { reviews: { orderBy: { createdAt: "desc" } } },
  });
  if (!car) {
    return null;
  }
  return car.reviews.map(toPublicReview);
}

function toPublicReview(review: {
  id: string;
  carId: string;
  qrId: string;
  rating: number;
  text: string;
  reviewer: string;
}): PublicReview {
  return {
    id: review.id,
    carId: review.carId,
    qrId: review.qrId,
    rating: review.rating,
    text: review.text,
    reviewer: review.reviewer,
  };
}

/**
 * Saves a car only after the user has confirmed the registration fields.
 * Passport and PESEL stay out of the public catalog mapping above.
 */
export async function createCarFromUpload(
  owner: AuthOwner,
  upload: CarUpload,
  accessToken: string,
) {
  if (upload.rodoAccepted !== true) {
    throw new CarUploadError("Нужно согласие на хранение данных по RODO", 400);
  }
  await ensureOwner(owner);

  const uploadId = randomBytes(16).toString("hex");
  const dir = path.join(uploadsRoot(), uploadId);
  await mkdir(dir, { recursive: true });
  try {
    const registrationFile = await storePhoto(
      dir,
      "registration-certificate",
      upload.registrationFront.bytes,
    );
    const registrationBackFile = await storePhoto(
      dir,
      "registration-certificate-back",
      upload.registrationBack.bytes,
    );
    const fields = upload.registration;
    const prefix = `uploads/${uploadId}`;
    const ownerPassportPhoto = upload.ownerPassport
      ? `${prefix}/${await storePhoto(dir, "owner-passport", upload.ownerPassport.bytes)}`
      : upload.passportPhotoUrl;
    if (!ownerPassportPhoto) {
      throw new CarUploadError("Сначала подтвердите личность или компанию в личном офисе", 403);
    }
    await ensureRegistrationAvailable(fields.registrationNumber);
    const created = await prisma.car.create({
      data: {
        ownerId: owner.id,
        make: fields.make,
        model: fields.model,
        year: fields.year,
        vin: fields.vin,
        ownerName: fields.ownerName,
        registrationNumber: fields.registrationNumber,
        vehicleType: fields.vehicleType,
        pesel: fields.pesel,
        ownerPostalCode: fields.ownerPostalCode,
        ownerCity: fields.ownerCity,
        ownerStreet: fields.ownerStreet,
        ownerBuilding: fields.ownerBuilding,
        secondOwnerName: fields.secondOwnerName,
        secondOwnerPesel: fields.secondOwnerPesel,
        secondOwnerPostalCode: fields.secondOwnerPostalCode,
        secondOwnerCity: fields.secondOwnerCity,
        secondOwnerStreet: fields.secondOwnerStreet,
        secondOwnerBuilding: fields.secondOwnerBuilding,
        twoOwners: fields.twoOwners,
        vehicleUse: fields.vehicleUse,
        qrId: fields.registrationNumber,
        registrationCertificatePhoto: `${prefix}/${registrationFile}`,
        registrationCertificateBackPhoto: `${prefix}/${registrationBackFile}`,
        ownerPassportPhoto,
        confirmedByUser: true,
        rodoAccepted: true,
        rodoAcceptedAt: new Date(),
      },
    });
    try {
      await storeSourcePhotos(created.id, created.ownerId, upload.carPhotos, accessToken);
      return created;
    } catch (error) {
      console.error(error instanceof Error ? error.message : "source photo upload failed");
      return Object.assign(created, {
        photoWarning: "Автомобиль сохранён, но фото не удалось сохранить.",
      });
    }
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

export async function storeSourcePhotos(
  carId: string,
  ownerId: string,
  photos: PhotoUpload[],
  accessToken: string,
): Promise<void> {
  const existing = await prisma.carSourcePhoto.count({ where: { carId } });
  if (photos.length === 0 || existing + photos.length > MAX_SOURCE_PHOTOS) {
    throw new CarUploadError(`Можно хранить не больше ${MAX_SOURCE_PHOTOS} фото автомобиля`, 400);
  }
  for (const photo of photos) {
    const mediaType = photoMediaType(photo.bytes);
    if (!mediaType) {
      throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    const id = randomBytes(12).toString("hex");
    const url = await uploadCatalogPhoto(
      accessToken,
      ownerId,
      carId,
      `sources/${id}`,
      photo.bytes,
      mediaType,
    );
    await prisma.carSourcePhoto.create({ data: { id, carId, url } });
  }
}

/** Front-left is generated from the best real front-side photo. Other exteriors copy that view. Interior is only enhanced, never invented. */
export async function generateCatalogForCar(
  ownerId: string,
  carId: string,
  accessToken: string,
): Promise<void> {
  const car = await prisma.car.findUnique({
    where: { id: carId },
    include: { sourcePhotos: { orderBy: { createdAt: "asc" } } },
  });
  if (!car || car.ownerId !== ownerId) {
    throw new CarUploadError("Автомобиль не найден", 404);
  }
  const urls = car.sourcePhotos.map((photo) => photo.url).filter(isRemotePhoto);
  if (urls.length === 0) {
    throw new CarUploadError("Сначала загрузите фото автомобиля", 400);
  }
  const classified = await classifyCarPhotos(urls);
  const referenceIndex = pickBest(classified, "front-side");
  if (referenceIndex === null || !urls[referenceIndex]) {
    throw new CarUploadError("Нужно реальное фото автомобиля спереди-сбоку", 400);
  }
  const referenceUrl = urls[referenceIndex];
  const taxi = car.vehicleUse === "Такси";
  const frontLeftUrl = await saveGeneratedView(car, "frontLeft", accessToken, [referenceUrl], exteriorPrompt("frontLeft", taxi));
  const exteriorFollowUps: Array<Exclude<CatalogViewId, "frontLeft" | "passenger" | "driver">> = [
    "frontRight",
    "rearLeft",
    "rearRight",
  ];
  for (const view of exteriorFollowUps) {
    try {
      await saveGeneratedView(
        car,
        view,
        accessToken,
        [referenceUrl, frontLeftUrl],
        exteriorPrompt(view, taxi),
      );
    } catch (error) {
      if (error instanceof CarImageError && error.status === 402) {
        throw error;
      }
      console.error(error instanceof Error ? error.message : "catalog photo failed");
    }
  }
  await saveInteriorView(car, "passenger", "interior-passenger", classified, urls, accessToken);
  await saveInteriorView(car, "driver", "interior-driver", classified, urls, accessToken);
}

const MAX_DAMAGE_CLOSEUPS = 4;

/** Edits each real photo in place. Catalog columns stay untouched. Damage close-ups are appended. */
export async function processMinimalPhotosForCar(
  ownerId: string,
  carId: string,
  accessToken: string,
): Promise<void> {
  const car = await prisma.car.findUnique({
    where: { id: carId },
    include: {
      sourcePhotos: { orderBy: { createdAt: "asc" } },
      minimalPhotos: true,
    },
  });
  if (!car || car.ownerId !== ownerId) {
    throw new CarUploadError("Автомобиль не найден", 404);
  }
  const urls = car.sourcePhotos.map((photo) => photo.url).filter(isRemotePhoto);
  if (urls.length === 0) {
    throw new CarUploadError("Сначала загрузите фото автомобиля", 400);
  }
  const work = minimalWork(await classifyMinimalPhotos(urls), urls.length);
  if (work.edits.length === 0) {
    throw new CarUploadError("Нет фото автомобиля для минимальной обработки", 400);
  }
  const saved: Array<{ id: string; carId: string; url: string; label: string; sort: number }> = [];
  const damaged: number[] = [];
  let exteriorCount = 0;
  let interiorCount = 0;
  for (const edit of work.edits) {
    const source = urls[edit.index];
    if (!source) {
      continue;
    }
    const prompt = edit.role === "exterior" ? minimalExteriorPrompt() : minimalInteriorPrompt();
    try {
      const image = await editCatalogPhoto([source], prompt);
      const id = randomBytes(12).toString("hex");
      const url = await uploadCatalogPhoto(accessToken, car.ownerId, car.id, `minimal/${id}`, image.bytes, image.mediaType);
      const label = edit.role === "exterior" ? `обработка ${++exteriorCount}` : `салон ${++interiorCount}`;
      saved.push({ id, carId: car.id, url, label, sort: saved.length });
      if (edit.damage) {
        damaged.push(edit.index);
      }
    } catch (error) {
      if (error instanceof CarImageError && error.status === 402) {
        throw error;
      }
      console.error(error instanceof Error ? error.message : "minimal photo failed");
    }
  }
  if (saved.length === 0) {
    throw new CarUploadError("Не удалось обработать фото", 502);
  }
  let damageCount = 0;
  for (const index of damaged.slice(0, MAX_DAMAGE_CLOSEUPS)) {
    const source = urls[index];
    if (!source) {
      continue;
    }
    try {
      const image = await editCatalogPhoto([source], minimalDamagePrompt());
      const id = randomBytes(12).toString("hex");
      const url = await uploadCatalogPhoto(accessToken, car.ownerId, car.id, `minimal/${id}`, image.bytes, image.mediaType);
      saved.push({
        id,
        carId: car.id,
        url,
        label: `повреждение ${++damageCount}`,
        sort: saved.length,
      });
    } catch (error) {
      if (error instanceof CarImageError && error.status === 402) {
        throw error;
      }
      console.error(error instanceof Error ? error.message : "damage close-up failed");
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.carMinimalPhoto.deleteMany({ where: { carId: car.id } });
    await tx.carMinimalPhoto.createMany({ data: saved });
  });
  const kept = new Set(saved.map((photo) => photo.url));
  for (const previous of car.minimalPhotos) {
    if (!kept.has(previous.url)) {
      await deleteRemotePhoto(accessToken, previous.url).catch(() => undefined);
    }
  }
}

/** Studio retouch of each real exterior photo. Catalog and minimal photos stay untouched. */
export async function processStudioPhotosForCar(
  ownerId: string,
  carId: string,
  accessToken: string,
): Promise<void> {
  const car = await prisma.car.findUnique({
    where: { id: carId },
    include: {
      sourcePhotos: { orderBy: { createdAt: "asc" } },
      studioPhotos: true,
    },
  });
  if (!car || car.ownerId !== ownerId) {
    throw new CarUploadError("Автомобиль не найден", 404);
  }
  const urls = car.sourcePhotos.map((photo) => photo.url).filter(isRemotePhoto);
  if (urls.length === 0) {
    throw new CarUploadError("Сначала загрузите фото автомобиля", 400);
  }
  const indexes = studioExteriorIndexes(await classifyMinimalPhotos(urls), urls.length);
  if (indexes.length === 0) {
    throw new CarUploadError("Нет внешнего фото автомобиля для студийной обработки", 400);
  }
  const saved: Array<{ id: string; carId: string; url: string; label: string; sort: number }> = [];
  const prompt = studioPrompt();
  for (const index of indexes) {
    const source = urls[index];
    if (!source) {
      continue;
    }
    try {
      const image = await editCatalogPhoto([source], prompt);
      const id = randomBytes(12).toString("hex");
      const url = await uploadCatalogPhoto(accessToken, car.ownerId, car.id, `studio/${id}`, image.bytes, image.mediaType);
      saved.push({ id, carId: car.id, url, label: `студия ${saved.length + 1}`, sort: saved.length });
    } catch (error) {
      if (error instanceof CarImageError && error.status === 402) {
        throw error;
      }
      console.error(error instanceof Error ? error.message : "studio photo failed");
    }
  }
  if (saved.length === 0) {
    throw new CarUploadError("Не удалось сделать студийную обработку", 502);
  }
  await prisma.$transaction(async (tx) => {
    await tx.carStudioPhoto.deleteMany({ where: { carId: car.id } });
    await tx.carStudioPhoto.createMany({ data: saved });
  });
  const kept = new Set(saved.map((photo) => photo.url));
  for (const previous of car.studioPhotos) {
    if (!kept.has(previous.url)) {
      await deleteRemotePhoto(accessToken, previous.url).catch(() => undefined);
    }
  }
}

async function saveGeneratedView(
  car: { id: string; ownerId: string } & Record<(typeof VIEW_COLUMN)[CatalogViewId], string | null>,
  view: CatalogViewId,
  accessToken: string,
  referenceUrls: string[],
  prompt: string,
): Promise<string> {
  const image = await editCatalogPhoto(referenceUrls, prompt);
  const column = VIEW_COLUMN[view];
  const url = await uploadCatalogPhoto(
    accessToken,
    car.ownerId,
    car.id,
    view,
    image.bytes,
    image.mediaType,
  );
  const previous = car[column];
  await prisma.car.update({ where: { id: car.id }, data: { [column]: url } });
  car[column] = url;
  if (previous && previous !== url) {
    await deleteRemotePhoto(accessToken, previous).catch(() => undefined);
  }
  return url;
}

async function saveInteriorView(
  car: { id: string; ownerId: string } & Record<(typeof VIEW_COLUMN)[CatalogViewId], string | null>,
  view: "passenger" | "driver",
  kind: "interior-passenger" | "interior-driver",
  classified: Awaited<ReturnType<typeof classifyCarPhotos>>,
  urls: string[],
  accessToken: string,
): Promise<void> {
  const index = pickBest(classified, kind);
  const source = index === null ? null : urls[index];
  if (!source) {
    const column = VIEW_COLUMN[view];
    const previous = car[column];
    if (!previous) {
      return;
    }
    await prisma.car.update({ where: { id: car.id }, data: { [column]: null } });
    car[column] = null;
    await deleteRemotePhoto(accessToken, previous).catch(() => undefined);
    return;
  }
  await saveGeneratedView(car, view, accessToken, [source], interiorPrompt());
}

export const PHOTO_SLOTS = [
  "frontLeft",
  "frontRight",
  "rearLeft",
  "rearRight",
  "dashboard",
  "rearSeats",
  "front",
  "side",
  "rear",
  "interior",
] as const;
export type PhotoSlot = (typeof PHOTO_SLOTS)[number];

export function isPhotoSlot(value: string): value is PhotoSlot {
  return (PHOTO_SLOTS as readonly string[]).includes(value);
}

export function absoluteStoredPhoto(stored: string): string {
  const backendRoot = path.resolve(path.join(__dirname, ".."));
  const uploads = path.resolve(backendRoot, "uploads");
  const full = path.resolve(backendRoot, stored);
  if (full !== uploads && !full.startsWith(`${uploads}${path.sep}`)) {
    throw new CarUploadError("Некорректный путь фото", 400);
  }
  return full;
}

export async function writeSlotPhoto(carId: string, slot: PhotoSlot, bytes: Buffer): Promise<string> {
  if (!/^[a-z0-9]+$/i.test(carId)) {
    throw new CarUploadError("Некорректный автомобиль", 400);
  }
  const kind = imageKind(bytes);
  if (!kind) {
    throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
  }
  const dir = path.join(uploadsRoot(), "cars", carId);
  await mkdir(dir, { recursive: true });
  const filename = `${slot}.${kind}`;
  await writeFile(path.join(dir, filename), bytes);
  return `uploads/cars/${carId}/${filename}`;
}

export async function ensureRegistrationAvailable(
  plate: string | null,
  exceptId?: string,
): Promise<void> {
  if (!plate) {
    return;
  }
  const taken = await prisma.car.findFirst({
    where: {
      ...(exceptId ? { id: { not: exceptId } } : {}),
      OR: [{ registrationNumber: plate }, { qrId: plate }],
    },
    select: { id: true },
  });
  if (taken) {
    throw new CarUploadError("Автомобиль с таким регистрационным номером уже есть", 409);
  }
}

export async function removeStoredFile(
  stored: string | null | undefined,
  accessToken?: string,
): Promise<void> {
  if (!stored) {
    return;
  }
  if (isRemotePhoto(stored)) {
    if (accessToken) {
      await deleteRemotePhoto(accessToken, stored);
    }
    return;
  }
  await rm(absoluteStoredPhoto(stored), { force: true });
}
