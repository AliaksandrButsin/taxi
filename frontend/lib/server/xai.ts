import { PortalError } from "@/lib/server/errors";
import type { RegistrationDraft } from "@/lib/registration";

const RESPONSES_URL = "https://api.x.ai/v1/responses";
const EDITS_URL = "https://api.x.ai/v1/images/edits";
const VISION_MODEL = process.env.XAI_VISION_MODEL?.trim() || "grok-4.7";
const IMAGE_MODEL = process.env.XAI_IMAGE_MODEL?.trim() || "grok-imagine-image-2.0";

type Photo = { bytes: Uint8Array; mediaType: string };

const CLASSIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["files"],
  properties: {
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "kind"],
        properties: {
          index: { type: "integer" },
          kind: { type: "string", enum: ["registration", "identity", "car", "unknown"] },
        },
      },
    },
  },
} as const;

const DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "documentKind",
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
    "firstRegistrationDate",
    "issueDate",
    "validUntil",
    "issuingAuthority",
    "blankNumber",
    "fuel",
    "massNotes",
    "taxi",
  ],
  properties: {
    documentKind: { type: "string", enum: ["permanent", "temporary"] },
    year: { type: "string" },
    ownerName: { type: "string" },
    pesel: { type: "string" },
    postalCode: { type: "string" },
    city: { type: "string" },
    street: { type: "string" },
    building: { type: "string" },
    secondOwnerName: { type: "string" },
    secondPesel: { type: "string" },
    secondPostalCode: { type: "string" },
    secondCity: { type: "string" },
    secondStreet: { type: "string" },
    secondBuilding: { type: "string" },
    registrationNumber: { type: "string" },
    make: { type: "string" },
    vehicleType: { type: "string" },
    model: { type: "string" },
    vin: { type: "string" },
    firstRegistrationDate: { type: "string" },
    issueDate: { type: "string" },
    validUntil: { type: "string" },
    issuingAuthority: { type: "string" },
    blankNumber: { type: "string" },
    fuel: { type: "string" },
    massNotes: { type: "string" },
    taxi: { type: "boolean" },
  },
} as const;

function key(): string {
  const value = process.env.XAI_API_KEY?.trim() ?? "";
  if (!value) {
    throw new PortalError("Распознавание фотографий требует XAI_API_KEY.", 503);
  }
  return value;
}

function dataUrl(photo: Photo): string {
  return `data:${photo.mediaType};base64,${Buffer.from(photo.bytes).toString("base64")}`;
}

function outputText(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "";
  }
  const record = payload as { output_text?: unknown; output?: unknown };
  if (typeof record.output_text === "string") {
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

async function ask(content: Array<Record<string, unknown>>, schema: object, name: string): Promise<unknown> {
  const apiKey = key();
  let response: Response;
  try {
    response = await fetch(RESPONSES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: VISION_MODEL,
        input: [{ role: "user", content }],
        text: { format: { type: "json_schema", name, strict: true, schema } },
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new PortalError("Не удалось связаться с моделью распознавания", 502);
  }
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new PortalError(response.status === 401 ? "Ключ XAI_API_KEY отклонён" : "Модель не разобрала фото", 502);
  }
  try {
    return JSON.parse(outputText(payload)) as unknown;
  } catch {
    throw new PortalError("Не удалось разобрать ответ распознавания", 502);
  }
}

export async function classifyPhotos(photos: Photo[]): Promise<Array<"registration" | "identity" | "car" | "unknown">> {
  if (photos.length === 0) {
    return [];
  }
  const content: Array<Record<string, unknown>> = [];
  photos.forEach((photo, index) => {
    content.push({ type: "input_text", text: `Файл ${index}.` });
    content.push({ type: "input_image", image_url: dataUrl(photo), detail: "low" });
  });
  content.push({
    type: "input_text",
    text: "Для каждого файла верни index и kind: registration (техпаспорт), identity (паспорт человека), car (фото автомобиля) или unknown. Ничего не выдумывай.",
  });
  const parsed = await ask(content, CLASSIFY_SCHEMA, "upload_kinds");
  const files =
    parsed && typeof parsed === "object" && Array.isArray((parsed as { files?: unknown }).files)
      ? (parsed as { files: Array<{ index?: unknown; kind?: unknown }> }).files
      : [];
  return photos.map((_, index) => {
    const match = files.find((file) => file.index === index);
    const kind = match?.kind;
    return kind === "registration" || kind === "identity" || kind === "car" ? kind : "unknown";
  });
}

export async function recognizeRegistration(front: Photo, back: Photo): Promise<RegistrationDraft> {
  const parsed = await ask(
    [
      { type: "input_text", text: "Первая сторона польского техпаспорта." },
      { type: "input_image", image_url: dataUrl(front), detail: "high" },
      { type: "input_text", text: "Вторая сторона того же техпаспорта." },
      { type: "input_image", image_url: dataUrl(back), detail: "high" },
      {
        type: "input_text",
        text: "Верни поля, которые реально напечатаны. Пустая строка, если поля не видно. year — четыре цифры года выпуска. taxi true только если видно слово TAXI. Ничего не выдумывай.",
      },
    ],
    DRAFT_SCHEMA,
    "registration_draft",
  );
  const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  const text = (name: string) => (typeof body[name] === "string" ? body[name] : "");
  return {
    documentKind: body.documentKind === "temporary" ? "temporary" : "permanent",
    year: text("year"),
    ownerName: text("ownerName"),
    pesel: text("pesel"),
    postalCode: text("postalCode"),
    city: text("city"),
    street: text("street"),
    building: text("building"),
    secondOwnerName: text("secondOwnerName"),
    secondPesel: text("secondPesel"),
    secondPostalCode: text("secondPostalCode"),
    secondCity: text("secondCity"),
    secondStreet: text("secondStreet"),
    secondBuilding: text("secondBuilding"),
    registrationNumber: text("registrationNumber"),
    make: text("make"),
    vehicleType: text("vehicleType"),
    model: text("model"),
    vin: text("vin"),
    firstRegistrationDate: text("firstRegistrationDate"),
    issueDate: text("issueDate"),
    validUntil: text("validUntil"),
    issuingAuthority: text("issuingAuthority"),
    blankNumber: text("blankNumber"),
    fuel: text("fuel"),
    massNotes: text("massNotes"),
    vehicleUse: body.taxi === true ? "Такси" : "Авто для регистрации в такси",
    twoOwners: text("secondOwnerName").length > 0,
  };
}

export async function editCarPhoto(photo: Photo, prompt: string): Promise<{ bytes: Uint8Array; mediaType: string }> {
  const apiKey = key();
  let response: Response;
  try {
    response = await fetch(EDITS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        prompt,
        response_format: "b64_json",
        aspect_ratio: "16:9",
        n: 1,
        image: { url: dataUrl(photo), type: "image_url" },
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new PortalError("Не удалось связаться с моделью обработки фото", 502);
  }
  const payload = (await response.json().catch(() => null)) as {
    data?: Array<{ b64_json?: string }>;
  } | null;
  if (!response.ok || !payload?.data?.[0]?.b64_json) {
    throw new PortalError(response.status === 401 ? "Ключ XAI_API_KEY отклонён" : "Не удалось обработать фото", 502);
  }
  return { bytes: Buffer.from(payload.data[0].b64_json, "base64"), mediaType: photo.mediaType };
}
