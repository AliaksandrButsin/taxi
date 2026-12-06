import { randomBytes } from "crypto";
import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "./load-env";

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
  registrationCertificate: PhotoUpload;
  ownerPassport: PhotoUpload;
  carPhoto?: PhotoUpload;
  rodoAccepted: boolean;
};

type ImageKind = "jpg" | "png" | "webp";

function uploadsRoot(): string {
  return path.join(__dirname, "..", "uploads");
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

/**
 * Photos are stored as files. Make, model, year, VIN and owner name stay
 * unrecognized until document parsing is connected.
 */
export async function createCarFromUpload(owner: AuthOwner, upload: CarUpload) {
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
      upload.registrationCertificate.bytes,
    );
    const passportFile = await storePhoto(dir, "owner-passport", upload.ownerPassport.bytes);
    const carFile = upload.carPhoto
      ? await storePhoto(dir, "car", upload.carPhoto.bytes)
      : null;
    const prefix = `uploads/${uploadId}`;
    return await prisma.car.create({
      data: {
        ownerId: owner.id,
        make: "не распознано",
        model: "не распознано",
        year: 0,
        vin: "не распознано",
        ownerName: "не распознано",
        registrationCertificatePhoto: `${prefix}/${registrationFile}`,
        ownerPassportPhoto: `${prefix}/${passportFile}`,
        photoFront: carFile ? `${prefix}/${carFile}` : null,
        confirmedByUser: false,
        rodoAccepted: true,
        rodoAcceptedAt: new Date(),
      },
    });
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
