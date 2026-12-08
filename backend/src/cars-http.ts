import { randomBytes } from "crypto";
import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import { PrismaClient, type CarClass } from "@prisma/client";
import { improveRealPhoto, REAL_SLOTS, type RealSlot } from "./car-images";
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
  ownerPassport: PhotoUpload;
  carPhotos: Record<RealSlot, PhotoUpload>;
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
  { slot: "frontLeft", angle: "передний левый", column: "photoFrontLeft" },
  { slot: "frontRight", angle: "передний правый", column: "photoFrontRight" },
  { slot: "rearLeft", angle: "задний левый", column: "photoRearLeft" },
  { slot: "rearRight", angle: "задний правый", column: "photoRearRight" },
  { slot: "dashboard", angle: "панель", column: "photoDashboard" },
  { slot: "rearSeats", angle: "задние сиденья", column: "photoRearSeats" },
] as const;

const LEGACY_GALLERY = [
  { angle: "спереди", column: "photoFront" },
  { angle: "сбоку", column: "photoSide" },
  { angle: "сзади", column: "photoRear" },
  { angle: "салон", column: "photoInterior" },
] as const;

const SLOT_COLUMN = {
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
};

export function catalogGallery(car: GalleryCar): Array<{ angle: string; url: string | null }> {
  const current = GALLERY.map((item) => {
    const stored = car[item.column];
    return { angle: item.angle, url: isRemotePhoto(stored) ? stored : null };
  });
  const legacy = LEGACY_GALLERY.flatMap((item) => {
    const stored = car[item.column];
    return isRemotePhoto(stored) ? [{ angle: item.angle, url: stored }] : [];
  });
  return [...current, ...legacy];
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
    },
  });
  if (!car) {
    return null;
  }
  return {
    ...toCatalogCar(car),
    photos: catalogGallery(car),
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
    const passportFile = await storePhoto(dir, "owner-passport", upload.ownerPassport.bytes);
    const fields = upload.registration;
    const prefix = `uploads/${uploadId}`;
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
        ownerPassportPhoto: `${prefix}/${passportFile}`,
        confirmedByUser: true,
        rodoAccepted: true,
        rodoAcceptedAt: new Date(),
      },
    });
    try {
      return await improveUploadedPhotos(
        created,
        upload.carPhotos,
        accessToken,
        fields.vehicleUse === "Такси",
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : "photo generation failed");
      const saved = await prisma.car.findUnique({ where: { id: created.id } });
      return Object.assign(saved ?? created, {
        photoWarning: "Автомобиль сохранён. Фото загружены без улучшения стиля.",
      });
    }
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

/** Improves each real photo once. An existing link is left as it is. */
async function improveUploadedPhotos<
  T extends { id: string; ownerId: string } & Record<(typeof SLOT_COLUMN)[RealSlot], string | null>,
>(car: T, photos: Record<RealSlot, PhotoUpload>, accessToken: string, taxi: boolean): Promise<T> {
  let enhanced = 0;
  const current = { ...car };
  for (const slot of REAL_SLOTS) {
    if (current[SLOT_COLUMN[slot]]) {
      continue;
    }
    const mediaType = photoMediaType(photos[slot].bytes);
    if (!mediaType) {
      throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    let image = { bytes: photos[slot].bytes, mediaType };
    try {
      image = await improveRealPhoto(image, slot, taxi);
      enhanced += 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : "photo improvement failed");
    }
    try {
      const url = await uploadCatalogPhoto(
        accessToken,
        car.ownerId,
        car.id,
        slot,
        image.bytes,
        image.mediaType,
      );
      current[SLOT_COLUMN[slot]] = url;
      await prisma.car.update({
        where: { id: car.id },
        data: { [SLOT_COLUMN[slot]]: url },
      });
    } catch (error) {
      console.error(error instanceof Error ? error.message : "photo upload failed");
    }
  }
  const stored = REAL_SLOTS.some((slot) => current[SLOT_COLUMN[slot]]);
  if (!stored) {
    return Object.assign(current, {
      photoWarning: "Автомобиль сохранён, но фото не удалось сохранить.",
    });
  }
  if (enhanced === 0) {
    return Object.assign(current, {
      photoWarning: "Автомобиль сохранён. Фото загружены без улучшения стиля.",
    });
  }
  return current;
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
