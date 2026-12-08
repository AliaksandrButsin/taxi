const IMAGE_MODEL = process.env.XAI_IMAGE_MODEL ?? "grok-imagine-image-2.0";
const GENERATIONS_URL = "https://api.x.ai/v1/images/generations";
const EDITS_URL = "https://api.x.ai/v1/images/edits";

export const CATALOG_ANGLES = ["front", "side", "rear", "interior"] as const;
export type CatalogAngle = (typeof CATALOG_ANGLES)[number];

const STYLE =
  "Photorealistic taxi catalog photograph, seamless light gray studio background, soft even daylight, no people, no text, no watermark, no license plate, sharp commercial photo, entire subject in frame";

export class CarImageError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type GeneratedImage = {
  bytes: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
};

export function canGenerateFromIdentity(make: string, model: string, year: number): boolean {
  return usableName(make) && usableName(model) && year >= 1950 && year <= 2030;
}

function usableName(value: string): boolean {
  const text = value.trim().toLocaleLowerCase("ru");
  return text.length >= 2 && text !== "не распознано";
}

function subject(make: string, model: string, year: number): string {
  return `${year} ${make.trim()} ${model.trim()}`;
}

function promptFor(angle: CatalogAngle, make: string, model: string, year: number): string {
  const car = subject(make, model, year);
  if (angle === "front") {
    return `${STYLE}. Full front view of a ${car}, camera at bumper height.`;
  }
  if (angle === "side") {
    return `${STYLE}. Full left side profile of this same ${car}. Keep the paint, wheels and body exactly.`;
  }
  if (angle === "rear") {
    return `${STYLE}. Full rear view of this same ${car}. Keep the paint, wheels and body exactly.`;
  }
  return `${STYLE}. Front cabin of this same ${car}, seen from the back seat toward the dashboard. No people.`;
}

function mediaTypeOf(value: unknown): GeneratedImage["mediaType"] {
  if (value === "image/png" || value === "image/webp" || value === "image/jpeg") {
    return value;
  }
  return "image/jpeg";
}

async function decodeImage(payload: unknown): Promise<GeneratedImage> {
  const data =
    payload && typeof payload === "object" && "data" in payload
      ? (payload as { data?: unknown }).data
      : null;
  const first = Array.isArray(data) ? data[0] : null;
  const item = first && typeof first === "object" ? (first as Record<string, unknown>) : {};
  if (typeof item.b64_json === "string" && item.b64_json.length > 0) {
    return { bytes: Buffer.from(item.b64_json, "base64"), mediaType: mediaTypeOf(item.mime_type) };
  }
  if (typeof item.url === "string" && item.url.startsWith("http")) {
    const file = await fetch(item.url);
    if (!file.ok) {
      throw new CarImageError("Генератор не отдал файл фото", 502);
    }
    const header = file.headers.get("content-type")?.split(";")[0]?.trim();
    return {
      bytes: Buffer.from(await file.arrayBuffer()),
      mediaType: mediaTypeOf(header ?? item.mime_type),
    };
  }
  throw new CarImageError("Генератор не вернул изображение", 502);
}

async function requestImage(url: string, body: Record<string, unknown>): Promise<GeneratedImage> {
  const key = process.env.XAI_API_KEY;
  if (!key) {
    throw new CarImageError("Задайте XAI_API_KEY", 500);
  }
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new CarImageError("Не удалось сгенерировать фото автомобиля", response.status);
  }
  return decodeImage(payload);
}

/** One catalog angle. Side, rear and interior reuse the front photo so the car stays the same. */
export async function generateCatalogAngle(
  angle: CatalogAngle,
  make: string,
  model: string,
  year: number,
  reference?: GeneratedImage,
): Promise<GeneratedImage> {
  const prompt = promptFor(angle, make, model, year);
  const base = {
    model: IMAGE_MODEL,
    prompt,
    response_format: "b64_json",
    aspect_ratio: "16:9",
    n: 1,
  };
  if (!reference) {
    return requestImage(GENERATIONS_URL, base);
  }
  try {
    return await requestImage(EDITS_URL, {
      ...base,
      image: {
        url: `data:${reference.mediaType};base64,${reference.bytes.toString("base64")}`,
        type: "image_url",
      },
    });
  } catch (error) {
    if (error instanceof CarImageError && (error.status === 401 || error.status === 403 || error.status === 500)) {
      throw error;
    }
    return requestImage(GENERATIONS_URL, base);
  }
}
