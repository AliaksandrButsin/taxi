const IMAGE_MODEL = process.env.XAI_IMAGE_MODEL ?? "grok-imagine-image-2.0";
const EDITS_URL = "https://api.x.ai/v1/images/edits";

/** Real photos required when a car is added. Text-only generation is not used. */
export const REAL_SLOTS = [
  "frontLeft",
  "frontRight",
  "rearLeft",
  "rearRight",
  "dashboard",
  "rearSeats",
] as const;
export type RealSlot = (typeof REAL_SLOTS)[number];

const EXTERIOR = new Set<RealSlot>(["frontLeft", "frontRight", "rearLeft", "rearRight"]);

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

function promptFor(slot: RealSlot, taxi: boolean): string {
  if (!EXTERIOR.has(slot)) {
    return "Improve this real cabin photograph into a clean catalog image. Keep the same interior, materials and camera angle. Soft even lighting, no people, no text, no watermark. Do not invent a different car.";
  }
  const lamp = taxi
    ? " Add one yellow taxi roof lamp centered on the roof toward the rear, with no lettering."
    : "";
  return `Improve this real car photograph into a clean catalog image. Keep the same car, paint, wheels and this exact corner angle. Seamless light gray background, soft even daylight, no people, no text, no watermark, no license plate.${lamp}`;
}

/** Edits the uploaded photo once. Does not invent a car from make and model. */
export async function improveRealPhoto(
  source: GeneratedImage,
  slot: RealSlot,
  taxi: boolean,
): Promise<GeneratedImage> {
  return requestImage(EDITS_URL, {
    model: IMAGE_MODEL,
    prompt: promptFor(slot, taxi),
    response_format: "b64_json",
    aspect_ratio: "16:9",
    n: 1,
    image: {
      url: `data:${source.mediaType};base64,${source.bytes.toString("base64")}`,
      type: "image_url",
    },
  });
}
