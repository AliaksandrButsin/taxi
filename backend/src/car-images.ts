const IMAGE_MODEL = process.env.XAI_IMAGE_MODEL ?? "grok-imagine-image-2.0";
const VISION_MODEL = process.env.XAI_VISION_MODEL ?? "grok-4.7";
const EDITS_URL = "https://api.x.ai/v1/images/edits";
const RESPONSES_URL = "https://api.x.ai/v1/responses";

export const BANS =
  "Do not invent parts. Do not remove doors. Do not change the car model. Keep consistent lighting and proportions.";

export const TAXI_LAMP =
  "Add one yellow taxi roof lamp, a small rectangular sign, strictly centered on the roof, the same size and the same position in every view. No lettering.";

const SOURCE_KINDS = ["front-side", "interior-passenger", "interior-driver", "other"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export type ClassifiedPhoto = {
  index: number;
  kind: SourceKind;
  quality: number;
};

export type CatalogViewId = "frontLeft" | "frontRight" | "rearLeft" | "rearRight" | "passenger" | "driver";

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

const CLASSIFY_PROMPT = `Classify every photo in order. Return one item per photo index.
kind:
- front-side: exterior three-quarter view that shows the front and one side of the whole car. Not a rear view, not a close-up, not the interior.
- interior-passenger: real cabin photo from the open right-hand passenger door, or clearly the front passenger cabin.
- interior-driver: real cabin photo from the rear seat looking toward the steering wheel.
- other: anything else.
quality is an integer from 1 to 5. Use 5 only when the subject is sharp, well lit, and fully visible. Do not call a rear or interior photo front-side.`;

const CLASSIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["photos"],
  properties: {
    photos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "kind", "quality"],
        properties: {
          index: { type: "integer" },
          kind: { type: "string", enum: [...SOURCE_KINDS] },
          quality: { type: "integer" },
        },
      },
    },
  },
} as const;

export function pickBest(photos: readonly ClassifiedPhoto[], kind: SourceKind): number | null {
  const matches = photos.filter((photo) => photo.kind === kind);
  if (matches.length === 0) {
    return null;
  }
  const best = [...matches].sort((left, right) => right.quality - left.quality || left.index - right.index)[0];
  return best.index;
}

export function exteriorPrompt(view: Exclude<CatalogViewId, "passenger" | "driver">, taxi: boolean): string {
  const lines: Record<typeof view, string> = {
    frontLeft:
      "Exact same car as in the reference photo. Keep the same color, wheels, headlights, body shape. Clean light gray background. Photorealistic. No changes to the car design.",
    frontRight: taxi
      ? "Same exact car, front-right three-quarter view. Opposite side from the reference. Same color, wheels, taxi sign."
      : "Same exact car, front-right three-quarter view. Opposite side from the reference. Same color, wheels.",
    rearLeft: "Same exact car, rear-left three-quarter view.",
    rearRight: "Same exact car, rear-right three-quarter view.",
  };
  return [lines[view], BANS, taxi ? TAXI_LAMP : ""].filter((part) => part.length > 0).join(" ");
}

export function interiorPrompt(): string {
  return `Slightly improve sharpness and even the lighting only. Do not change the viewpoint, seats, dashboard, doors, or camera angle. ${BANS}`;
}

const MINIMAL_ROLES = ["exterior", "interior", "taxi-lamp", "skip"] as const;
export type MinimalRole = (typeof MINIMAL_ROLES)[number];

export type MinimalClassified = {
  index: number;
  role: MinimalRole;
  damage: boolean;
};

export type MinimalEdit = {
  index: number;
  role: "exterior" | "interior";
  damage: boolean;
};

export const MINIMAL_BANS =
  "Do not invent parts. Do not remove doors. Do not change the car model. Do not repair or remove dents, scratches, stickers, or lettering on the body. Keep consistent lighting and proportions.";

export const MINIMAL_LAMP =
  "Add one white taxi roof lamp with the word TAXI, strictly centered on the roof. Use this same lamp, the same size, and the same position on every exterior photo.";

export const MINIMAL_LAMP_FROM_REFERENCE =
  "The second image is the reference taxi lamp. Place that exact lamp on the roof: white, with the word TAXI, strictly centered. Use this same lamp, the same size, and the same position on every exterior photo. Do not redesign the lamp.";

export function minimalExteriorPrompt(hasLampReference: boolean): string {
  const edit =
    "Minimal edit of the first photo. Replace the background with a uniform light gray. Slightly straighten the camera angle only if the same view stays. Do not change the car, its color, wheels, headlights, body shape, stickers, lettering, or damage. Photorealistic.";
  return [edit, hasLampReference ? MINIMAL_LAMP_FROM_REFERENCE : MINIMAL_LAMP, MINIMAL_BANS].join(" ");
}

export function minimalInteriorPrompt(): string {
  return `Minimal edit of this exact cabin photo. Slightly even the light and sharpness only. Do not change seats, dashboard, doors, camera angle, stickers, or damage. Do not add a taxi lamp. ${MINIMAL_BANS}`;
}

export function minimalDamagePrompt(): string {
  return `Same exact car and the same visible damage. Move closer to the damaged body panel. Do not repair dents, scratches, stickers, or lettering. Use a uniform light gray background only where the original background shows. If the roof is not in the frame, do not invent a roof or a lamp. Photorealistic. ${MINIMAL_BANS}`;
}

/** Lamp reference is kept out of the edit list. Damage close-ups are only for exterior photos. */
export function minimalWork(photos: readonly MinimalClassified[], count: number): {
  lampIndex: number | null;
  edits: MinimalEdit[];
} {
  const seen = new Set<number>();
  const ordered = [...photos]
    .filter((photo) => photo.index >= 0 && photo.index < count && !seen.has(photo.index) && seen.add(photo.index))
    .sort((left, right) => left.index - right.index);
  const lamp = ordered.find((photo) => photo.role === "taxi-lamp") ?? null;
  const edits = ordered.flatMap((photo): MinimalEdit[] => {
    if (photo.index === lamp?.index) {
      return [];
    }
    if (photo.role !== "exterior" && photo.role !== "interior") {
      return [];
    }
    return [{ index: photo.index, role: photo.role, damage: photo.role === "exterior" && photo.damage }];
  });
  return { lampIndex: lamp?.index ?? null, edits };
}

const MINIMAL_CLASSIFY_PROMPT = `Classify every photo in order. Return one item per photo index.
role:
- exterior: the outside of this car, any angle, including a close view of the body.
- interior: the cabin.
- taxi-lamp: a reference photo whose main subject is a taxi roof lamp, not the whole car.
- skip: a document, a person, or anything that is not this car.
damage is true only when the car body in that photo shows a dent, scratch, crack, or broken part. A clean car is false. A taxi lamp mounted on the roof is not damage.`;

const MINIMAL_CLASSIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["photos"],
  properties: {
    photos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "role", "damage"],
        properties: {
          index: { type: "integer" },
          role: { type: "string", enum: [...MINIMAL_ROLES] },
          damage: { type: "boolean" },
        },
      },
    },
  },
} as const;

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

function outputText(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "";
  }
  const record = payload as { output_text?: unknown; output?: unknown };
  if (typeof record.output_text === "string" && record.output_text.trim()) {
    return record.output_text;
  }
  if (!Array.isArray(record.output)) {
    return "";
  }
  const chunks: string[] = [];
  for (const item of record.output) {
    if (!item || typeof item !== "object" || !Array.isArray((item as { content?: unknown }).content)) {
      continue;
    }
    for (const part of (item as { content: unknown[] }).content) {
      if (
        part &&
        typeof part === "object" &&
        (part as { type?: unknown }).type === "output_text" &&
        typeof (part as { text?: unknown }).text === "string"
      ) {
        chunks.push((part as { text: string }).text);
      }
    }
  }
  return chunks.join("");
}

export async function classifyCarPhotos(urls: readonly string[]): Promise<ClassifiedPhoto[]> {
  const key = process.env.XAI_API_KEY;
  if (!key) {
    throw new CarImageError("Задайте XAI_API_KEY", 500);
  }
  const content: Array<Record<string, unknown>> = [];
  urls.forEach((url, index) => {
    content.push({ type: "input_text", text: `Photo ${index}.` });
    content.push({ type: "input_image", image_url: url, detail: "auto" });
  });
  content.push({ type: "input_text", text: CLASSIFY_PROMPT });
  const response = await fetch(RESPONSES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: VISION_MODEL,
      input: [{ role: "user", content }],
      text: {
        format: {
          type: "json_schema",
          name: "car_photo_kinds",
          strict: true,
          schema: CLASSIFY_SCHEMA,
        },
      },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    throw new CarImageError("Не удалось разобрать ракурсы фото", 502);
  }
  const payload = (await response.json().catch(() => null)) as unknown;
  let parsed: unknown;
  try {
    parsed = JSON.parse(outputText(payload));
  } catch {
    throw new CarImageError("Не удалось разобрать ракурсы фото", 502);
  }
  const photos =
    parsed && typeof parsed === "object" && Array.isArray((parsed as { photos?: unknown }).photos)
      ? (parsed as { photos: unknown[] }).photos
      : [];
  return photos.flatMap((item) => {
    if (!item || typeof item !== "object") {
      return [];
    }
    const index = (item as { index?: unknown }).index;
    const kind = (item as { kind?: unknown }).kind;
    const quality = (item as { quality?: unknown }).quality;
    if (typeof index !== "number" || !SOURCE_KINDS.includes(kind as SourceKind)) {
      return [];
    }
    const score = typeof quality === "number" ? Math.max(1, Math.min(5, Math.round(quality))) : 1;
    return [{ index, kind: kind as SourceKind, quality: score }];
  });
}

export async function classifyMinimalPhotos(urls: readonly string[]): Promise<MinimalClassified[]> {
  const key = process.env.XAI_API_KEY;
  if (!key) {
    throw new CarImageError("Задайте XAI_API_KEY", 500);
  }
  const content: Array<Record<string, unknown>> = [];
  urls.forEach((url, index) => {
    content.push({ type: "input_text", text: `Photo ${index}.` });
    content.push({ type: "input_image", image_url: url, detail: "auto" });
  });
  content.push({ type: "input_text", text: MINIMAL_CLASSIFY_PROMPT });
  const response = await fetch(RESPONSES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: VISION_MODEL,
      input: [{ role: "user", content }],
      text: {
        format: {
          type: "json_schema",
          name: "minimal_photo_roles",
          strict: true,
          schema: MINIMAL_CLASSIFY_SCHEMA,
        },
      },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    throw new CarImageError("Не удалось разобрать фото для обработки", 502);
  }
  const payload = (await response.json().catch(() => null)) as unknown;
  let parsed: unknown;
  try {
    parsed = JSON.parse(outputText(payload));
  } catch {
    throw new CarImageError("Не удалось разобрать фото для обработки", 502);
  }
  const photos =
    parsed && typeof parsed === "object" && Array.isArray((parsed as { photos?: unknown }).photos)
      ? (parsed as { photos: unknown[] }).photos
      : [];
  return photos.flatMap((item) => {
    if (!item || typeof item !== "object") {
      return [];
    }
    const index = (item as { index?: unknown }).index;
    const role = (item as { role?: unknown }).role;
    const damage = (item as { damage?: unknown }).damage;
    if (typeof index !== "number" || !MINIMAL_ROLES.includes(role as MinimalRole)) {
      return [];
    }
    return [{ index, role: role as MinimalRole, damage: damage === true }];
  });
}

async function requestEdit(body: Record<string, unknown>): Promise<GeneratedImage> {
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

/** One reference uses image. The real photo plus the approved front-left view uses images. */
export async function editCatalogPhoto(referenceUrls: readonly string[], prompt: string): Promise<GeneratedImage> {
  if (referenceUrls.length === 0) {
    throw new CarImageError("Нет фото для генерации", 400);
  }
  const base = {
    model: IMAGE_MODEL,
    prompt,
    response_format: "b64_json",
    aspect_ratio: "16:9",
    n: 1,
  };
  if (referenceUrls.length === 1) {
    return requestEdit({
      ...base,
      image: { url: referenceUrls[0], type: "image_url" },
    });
  }
  return requestEdit({
    ...base,
    images: referenceUrls.map((url) => ({ url, type: "image_url" })),
  });
}
