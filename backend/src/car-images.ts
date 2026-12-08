const IMAGE_MODEL = process.env.XAI_IMAGE_MODEL ?? "grok-imagine-image-2.0";
const EDITS_URL = "https://api.x.ai/v1/images/edits";
const MAX_REFERENCES = 5;

export const CATALOG_VIEWS = [
  {
    id: "frontRight",
    label: "спереди-справа",
    exterior: true,
    instruction: "Show this exact car from the front-right corner, three-quarter view, the whole vehicle in frame.",
  },
  {
    id: "frontLeft",
    label: "спереди-слева",
    exterior: true,
    instruction: "Show this exact car from the front-left corner, three-quarter view, the whole vehicle in frame.",
  },
  {
    id: "rearRight",
    label: "сзади-справа",
    exterior: true,
    instruction: "Show this exact car from the rear-right corner, three-quarter view, the whole vehicle in frame.",
  },
  {
    id: "rearLeft",
    label: "сзади-слева",
    exterior: true,
    instruction: "Show this exact car from the rear-left corner, three-quarter view, the whole vehicle in frame.",
  },
  {
    id: "passenger",
    label: "салон для пассажиров",
    exterior: false,
    instruction:
      "Show the passenger cabin of this exact car through the open right-hand passenger door. The door is open. Front seats and dashboard are visible. No people.",
  },
  {
    id: "driver",
    label: "салон для водителя",
    exterior: false,
    instruction:
      "Show the driver area of this exact car from the rear seat, looking forward at the steering wheel and dashboard. No people.",
  },
] as const;

export type CatalogView = (typeof CATALOG_VIEWS)[number];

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

/** Spread a long upload across the six views. Each request can take at most five photos. */
export function referenceWindow(urls: readonly string[], viewIndex: number): string[] {
  if (urls.length <= MAX_REFERENCES) {
    return [...urls];
  }
  const start = (viewIndex * 3) % urls.length;
  return Array.from({ length: MAX_REFERENCES }, (_, offset) => urls[(start + offset) % urls.length]);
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

async function requestImage(body: Record<string, unknown>): Promise<GeneratedImage> {
  const key = process.env.XAI_API_KEY;
  if (!key) {
    throw new CarImageError("Задайте XAI_API_KEY", 500);
  }
  const response = await fetch(EDITS_URL, {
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

function promptFor(view: CatalogView, taxi: boolean, count: number): string {
  const lamp =
    taxi && view.exterior
      ? " Add one yellow taxi roof lamp centered on the roof toward the rear, with no lettering."
      : "";
  const style =
    "Seamless light gray studio background, soft even daylight, no text, no watermark, no license plate. Keep the paint and body from the reference photos.";
  if (count === 1) {
    return `${view.instruction} ${style}${lamp}`;
  }
  const names = Array.from({ length: count }, (_, index) => `<IMAGE_${index}>`).join(", ");
  return `Reference photos of one car: ${names}. ${view.instruction} ${style}${lamp}`;
}

/** Builds one catalog view from the owner's photos. One photo uses image; several use images. */
export async function generateCatalogView(
  referenceUrls: readonly string[],
  view: CatalogView,
  taxi: boolean,
): Promise<GeneratedImage> {
  const refs = referenceUrls.slice(0, MAX_REFERENCES);
  if (refs.length === 0) {
    throw new CarImageError("Нет фото для генерации", 400);
  }
  const prompt = promptFor(view, taxi, refs.length);
  const base = {
    model: IMAGE_MODEL,
    prompt,
    response_format: "b64_json",
    aspect_ratio: "16:9",
    n: 1,
  };
  if (refs.length === 1) {
    return requestImage({
      ...base,
      image: { url: refs[0], type: "image_url" },
    });
  }
  return requestImage({
    ...base,
    images: refs.map((url) => ({ url, type: "image_url" })),
  });
}
