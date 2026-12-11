const BUCKET = "car-photos";

export class PhotoStorageError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function supabase(): { base: string; apiKey: string } {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const apiKey = process.env.SUPABASE_ANON_KEY;
  if (!base || !apiKey) {
    throw new PhotoStorageError("Задайте SUPABASE_URL и SUPABASE_ANON_KEY", 500);
  }
  return { base, apiKey };
}

export function isRemotePhoto(stored: string | null | undefined): stored is string {
  return typeof stored === "string" && /^https?:\/\//i.test(stored);
}

export function storageObjectPath(stored: string): string | null {
  try {
    const url = new URL(stored);
    const marker = `/storage/v1/object/public/${BUCKET}/`;
    const index = url.pathname.indexOf(marker);
    if (index < 0) {
      return null;
    }
    return decodeURIComponent(url.pathname.slice(index + marker.length));
  } catch {
    return null;
  }
}

function extension(mediaType: string): "jpg" | "png" | "webp" {
  if (mediaType === "image/png") {
    return "png";
  }
  if (mediaType === "image/webp") {
    return "webp";
  }
  return "jpg";
}

/** Uploads with the owner's session. The database stores only the public URL. */
export async function uploadCatalogPhoto(
  accessToken: string,
  ownerId: string,
  carId: string,
  slot: string,
  bytes: Buffer,
  mediaType: string,
): Promise<string> {
  const { base, apiKey } = supabase();
  const objectPath = `owners/${ownerId}/${carId}/${slot}.${extension(mediaType)}`;
  const response = await fetch(`${base}/storage/v1/object/${BUCKET}/${objectPath}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: apiKey,
      "Content-Type": mediaType,
      "x-upsert": "true",
      "cache-control": "public, max-age=31536000",
    },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) {
    throw new PhotoStorageError("Не удалось сохранить фото в хранилище", 502);
  }
  return `${base}/storage/v1/object/public/${BUCKET}/${objectPath}?v=${Date.now()}`;
}

export async function deleteRemotePhoto(accessToken: string, stored: string): Promise<void> {
  const objectPath = storageObjectPath(stored);
  if (!objectPath) {
    return;
  }
  const { base, apiKey } = supabase();
  const response = await fetch(`${base}/storage/v1/object/${BUCKET}/${objectPath}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: apiKey,
    },
  });
  if (!response.ok && response.status !== 404) {
    throw new PhotoStorageError("Не удалось удалить фото из хранилища", 502);
  }
}
