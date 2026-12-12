import { randomUUID } from "node:crypto";
import { sql } from "@/lib/server/db";
import { PortalError } from "@/lib/server/errors";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SOURCE_PHOTOS = 12;

export type StoredImage = {
  id: string;
  carId: string;
  kind: string;
  label: string;
  contentType: string;
};

export function imageUrl(id: string): string {
  return `/api/photos/${id}`;
}

export function mediaTypeOf(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export async function filesFrom(form: FormData, field: string): Promise<Uint8Array[]> {
  const photos: Uint8Array[] = [];
  for (const value of form.getAll(field)) {
    if (!(value instanceof File) || value.size === 0) {
      continue;
    }
    if (value.size > MAX_BYTES) {
      throw new PortalError("Каждое фото должно быть не больше 5 МБ", 400);
    }
    const bytes = new Uint8Array(await value.arrayBuffer());
    if (!mediaTypeOf(bytes)) {
      throw new PortalError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    photos.push(bytes);
  }
  return photos;
}

export async function saveCarImage(
  carId: string,
  kind: string,
  label: string,
  bytes: Uint8Array,
): Promise<StoredImage> {
  const contentType = mediaTypeOf(bytes);
  if (!contentType) {
    throw new PortalError("Нужны фотографии JPEG, PNG или WebP", 400);
  }
  if (kind === "source") {
    const existing = await sql<{ count: number }>(
      `select count(*)::int as count from "CarImage" where "carId" = $1 and kind = 'source'`,
      [carId],
    );
    if (Number(existing[0]?.count ?? 0) >= MAX_SOURCE_PHOTOS) {
      throw new PortalError("Можно загрузить не больше 12 фото автомобиля", 400);
    }
  }
  const id = randomUUID();
  await sql(
    `insert into "CarImage" (id, "carId", kind, label, "contentType", bytes) values ($1,$2,$3,$4,$5,$6)`,
    [id, carId, kind, label, contentType, Buffer.from(bytes)],
  );
  if (kind === "source") {
    await sql(`update "Car" set "photoFront" = $2 where id = $1 and "photoFront" is null`, [carId, imageUrl(id)]);
  }
  return { id, carId, kind, label, contentType };
}

export async function listCarImages(carId: string): Promise<StoredImage[]> {
  try {
    return await sql<StoredImage>(
      `select id, "carId" as "carId", kind, label, "contentType" as "contentType"
       from "CarImage" where "carId" = $1 order by "createdAt" asc`,
      [carId],
    );
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "42P01") {
      return [];
    }
    throw error;
  }
}

export async function deleteOwnedImage(ownerId: string, carId: string, imageId: string): Promise<void> {
  const rows = await sql<{ id: string }>(
    `delete from "CarImage"
     where id = $1 and "carId" = $2
       and "carId" in (select id from "Car" where id = $2 and "ownerId" = $3)
     returning id`,
    [imageId, carId, ownerId],
  );
  if (!rows[0]) {
    throw new PortalError("Фото не найдено", 404);
  }
}

export async function readOwnedImage(
  ownerId: string,
  id: string,
): Promise<{ contentType: string; bytes: Uint8Array } | null> {
  const rows = await sql<{ contentType: string; bytes: Uint8Array | Buffer | string }>(
    `select i."contentType" as "contentType", i.bytes
     from "CarImage" i
     join "Car" c on c.id = i."carId"
     where i.id = $1 and c."ownerId" = $2
       and i.kind not in ('registration-front', 'registration-back')`,
    [id, ownerId],
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  return { contentType: row.contentType, bytes: asBytes(row.bytes) };
}

export async function imageBytes(ownerId: string, id: string): Promise<Uint8Array | null> {
  const image = await readOwnedImage(ownerId, id);
  return image?.bytes ?? null;
}

function asBytes(value: Uint8Array | Buffer | string): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (typeof value === "string") {
    return Uint8Array.from(Buffer.from(value.replace(/^\\x/, ""), "hex"));
  }
  return new Uint8Array();
}
