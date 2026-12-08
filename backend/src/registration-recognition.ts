const VISION_MODEL = process.env.XAI_VISION_MODEL ?? "grok-4.7";
const XAI_RESPONSES_URL = "https://api.x.ai/v1/responses";

export const VEHICLE_USES = ["Такси", "Авто для регистрации в такси"] as const;
export type VehicleUse = (typeof VEHICLE_USES)[number];

export const UNRECOGNIZED = "не распознано";

export class RegistrationError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type RegistrationDraft = {
  year: string;
  ownerName: string;
  pesel: string;
  postalCode: string;
  city: string;
  street: string;
  building: string;
  secondOwnerName: string;
  secondPesel: string;
  secondPostalCode: string;
  secondCity: string;
  secondStreet: string;
  secondBuilding: string;
  registrationNumber: string;
  make: string;
  vehicleType: string;
  model: string;
  vin: string;
  vehicleUse: VehicleUse;
  twoOwners: boolean;
};

export type ConfirmedRegistration = {
  year: number;
  ownerName: string;
  pesel: string | null;
  ownerPostalCode: string | null;
  ownerCity: string | null;
  ownerStreet: string | null;
  ownerBuilding: string | null;
  secondOwnerName: string | null;
  secondOwnerPesel: string | null;
  secondOwnerPostalCode: string | null;
  secondOwnerCity: string | null;
  secondOwnerStreet: string | null;
  secondOwnerBuilding: string | null;
  registrationNumber: string | null;
  make: string;
  vehicleType: string | null;
  model: string;
  vin: string;
  vehicleUse: VehicleUse;
  twoOwners: boolean;
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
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
    "taxi",
  ],
  properties: {
    year: { type: "string", description: "ROK PRODUKCJI, four digits, or empty" },
    ownerName: { type: "string", description: "C.1.1 name and surname" },
    pesel: { type: "string", description: "C.1.2 PESEL" },
    postalCode: { type: "string", description: "C.1.3 postal code" },
    city: { type: "string", description: "C.1.3 city" },
    street: { type: "string", description: "C.1.3 street" },
    building: { type: "string", description: "C.1.3 house and apartment" },
    secondOwnerName: { type: "string", description: "C.2.1, empty if blank" },
    secondPesel: { type: "string", description: "C.2.2, empty if blank" },
    secondPostalCode: { type: "string", description: "C.2.3 postal code, empty if blank" },
    secondCity: { type: "string", description: "C.2.3 city, empty if blank" },
    secondStreet: { type: "string", description: "C.2.3 street, empty if blank" },
    secondBuilding: { type: "string", description: "C.2.3 house and apartment, empty if blank" },
    registrationNumber: { type: "string", description: "Field A" },
    make: { type: "string", description: "D.1" },
    vehicleType: { type: "string", description: "D.2, empty when the box is only dashes" },
    model: { type: "string", description: "D.3" },
    vin: { type: "string", description: "Field E" },
    taxi: { type: "boolean", description: "True only when the back shows the word TAXI" },
  },
} as const;

const PROMPT = `Это польский техпаспорт (dowód rejestracyjny). Первое фото — лицевая сторона, второе — оборотная.
Извлеки только перечисленные поля. Ничего не выдумывай. Если поле пустое, закрыто, не читается или его нет, верни пустую строку.
Лицевая сторона:
- year: ROK PRODUKCJI, только четыре цифры года.
- ownerName: C.1.1, имя и фамилия.
- pesel: C.1.2, PESEL.
- postalCode, city, street, building: C.1.3, адрес регистрации — индекс, город, улица, дом и квартира.
- secondOwnerName, secondPesel, secondPostalCode, secondCity, secondStreet, secondBuilding: C.2.1, C.2.2 и C.2.3. Если клетка пустая или в ней только прочерки, верни пустые строки.
- registrationNumber: поле A, регистрационный номер.
- make: D.1, марка.
- vehicleType: D.2, тип. Если в клетке только прочерки, точки или подчёркивания, верни пустую строку.
- model: D.3, модель.
- vin: поле E, VIN, без пробелов.
Оборотная сторона:
- taxi: true только если на обороте видна надпись TAXI латинскими буквами. Иначе false.
Не извлекай другие персональные данные.`;

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

/** Plate key for the QR link /review/[registrationNumber]. Letters and digits only. */
export function registrationKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function dashOnly(value: string): boolean {
  return value.length === 0 || /^[-–—._\s]+$/.test(value);
}

function meaningful(value: unknown): string {
  const text = clean(value);
  return dashOnly(text) ? "" : text;
}

function same(left: string, right: string): boolean {
  return left.toLocaleLowerCase("pl") === right.toLocaleLowerCase("pl");
}

function addressLine(parts: string[]): string {
  return parts.map(clean).filter((part) => part.length > 0).join(", ");
}

/** C.2 counts as a second owner only when at least one filled part differs from C.1. */
export function ownersDiffer(draft: {
  ownerName: string;
  pesel: string;
  postalCode: string;
  city: string;
  street: string;
  building: string;
  secondOwnerName: string;
  secondPesel: string;
  secondPostalCode: string;
  secondCity: string;
  secondStreet: string;
  secondBuilding: string;
}): boolean {
  const pairs: Array<[string, string]> = [
    [meaningful(draft.secondOwnerName), meaningful(draft.ownerName)],
    [meaningful(draft.secondPesel), meaningful(draft.pesel)],
    [
      addressLine([
        draft.secondPostalCode,
        draft.secondCity,
        draft.secondStreet,
        draft.secondBuilding,
      ].map(meaningful)),
      addressLine([draft.postalCode, draft.city, draft.street, draft.building].map(meaningful)),
    ],
  ];
  const filled = pairs.filter(([second]) => second.length > 0);
  if (filled.length === 0) {
    return false;
  }
  return filled.some(([second, first]) => !same(second, first));
}

export function draftFromModel(raw: unknown): RegistrationDraft {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const draft: RegistrationDraft = {
    year: yearText(clean(body.year)),
    ownerName: clean(body.ownerName),
    pesel: clean(body.pesel).replace(/\s+/g, ""),
    postalCode: clean(body.postalCode),
    city: clean(body.city),
    street: clean(body.street),
    building: clean(body.building),
    secondOwnerName: meaningful(body.secondOwnerName),
    secondPesel: meaningful(clean(body.secondPesel).replace(/\s+/g, "")),
    secondPostalCode: meaningful(body.secondPostalCode),
    secondCity: meaningful(body.secondCity),
    secondStreet: meaningful(body.secondStreet),
    secondBuilding: meaningful(body.secondBuilding),
    registrationNumber: registrationKey(clean(body.registrationNumber)),
    make: clean(body.make),
    vehicleType: dashOnly(clean(body.vehicleType)) ? "" : clean(body.vehicleType),
    model: clean(body.model),
    vin: clean(body.vin).replace(/\s+/g, "").toUpperCase(),
    vehicleUse: body.taxi === true ? "Такси" : "Авто для регистрации в такси",
    twoOwners: false,
  };
  draft.twoOwners = ownersDiffer(draft);
  return draft;
}

function yearText(value: string): string {
  const match = value.match(/\b(?:19|20)\d{2}\b/);
  if (!match) {
    return "";
  }
  const year = Number(match[0]);
  const max = new Date().getFullYear() + 1;
  return year >= 1950 && year <= max ? match[0] : "";
}

const LIMITS: Record<keyof RegistrationDraft, number> = {
  year: 32,
  ownerName: 160,
  pesel: 14,
  postalCode: 12,
  city: 80,
  street: 120,
  building: 40,
  secondOwnerName: 160,
  secondPesel: 14,
  secondPostalCode: 12,
  secondCity: 80,
  secondStreet: 120,
  secondBuilding: 40,
  registrationNumber: 16,
  make: 80,
  vehicleType: 80,
  model: 80,
  vin: 20,
  vehicleUse: 40,
  twoOwners: 1,
};

function readField(fields: Record<string, string>, name: keyof RegistrationDraft): string {
  const value = clean(fields[name]).slice(0, 500);
  if (value.length > LIMITS[name]) {
    throw new RegistrationError("Слишком длинное значение поля", 400);
  }
  return value;
}

function emptyToNull(value: string): string | null {
  return value.length === 0 ? null : value;
}

function requiredOrUnrecognized(value: string): string {
  return value.length === 0 ? UNRECOGNIZED : value;
}

export function confirmedFromFields(fields: Record<string, string>): ConfirmedRegistration {
  const vehicleUse = readField(fields, "vehicleUse");
  if (!VEHICLE_USES.includes(vehicleUse as VehicleUse)) {
    throw new RegistrationError("Укажите пометку: такси или авто для регистрации в такси", 400);
  }
  const draft: RegistrationDraft = {
    year: yearText(readField(fields, "year")),
    ownerName: readField(fields, "ownerName"),
    pesel: readField(fields, "pesel").replace(/\s+/g, ""),
    postalCode: readField(fields, "postalCode"),
    city: readField(fields, "city"),
    street: readField(fields, "street"),
    building: readField(fields, "building"),
    secondOwnerName: readField(fields, "secondOwnerName"),
    secondPesel: readField(fields, "secondPesel").replace(/\s+/g, ""),
    secondPostalCode: readField(fields, "secondPostalCode"),
    secondCity: readField(fields, "secondCity"),
    secondStreet: readField(fields, "secondStreet"),
    secondBuilding: readField(fields, "secondBuilding"),
    registrationNumber: registrationKey(readField(fields, "registrationNumber")),
    make: readField(fields, "make"),
    vehicleType: dashOnly(readField(fields, "vehicleType")) ? "" : readField(fields, "vehicleType"),
    model: readField(fields, "model"),
    vin: readField(fields, "vin").replace(/\s+/g, "").toUpperCase(),
    vehicleUse: vehicleUse as VehicleUse,
    twoOwners: false,
  };
  return {
    year: draft.year.length === 0 ? 0 : Number(draft.year),
    ownerName: requiredOrUnrecognized(draft.ownerName),
    pesel: emptyToNull(draft.pesel),
    ownerPostalCode: emptyToNull(draft.postalCode),
    ownerCity: emptyToNull(draft.city),
    ownerStreet: emptyToNull(draft.street),
    ownerBuilding: emptyToNull(draft.building),
    secondOwnerName: emptyToNull(meaningful(draft.secondOwnerName)),
    secondOwnerPesel: emptyToNull(meaningful(draft.secondPesel)),
    secondOwnerPostalCode: emptyToNull(meaningful(draft.secondPostalCode)),
    secondOwnerCity: emptyToNull(meaningful(draft.secondCity)),
    secondOwnerStreet: emptyToNull(meaningful(draft.secondStreet)),
    secondOwnerBuilding: emptyToNull(meaningful(draft.secondBuilding)),
    registrationNumber: emptyToNull(draft.registrationNumber),
    make: requiredOrUnrecognized(draft.make),
    vehicleType: emptyToNull(draft.vehicleType),
    model: requiredOrUnrecognized(draft.model),
    vin: requiredOrUnrecognized(draft.vin),
    vehicleUse: draft.vehicleUse,
    twoOwners: ownersDiffer(draft),
  };
}

type VisionPhoto = {
  bytes: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
};

function dataUrl(photo: VisionPhoto): string {
  return `data:${photo.mediaType};base64,${photo.bytes.toString("base64")}`;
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
    if (!item || typeof item !== "object") {
      continue;
    }
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) {
      continue;
    }
    for (const part of content) {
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

export async function recognizePolishRegistration(
  front: VisionPhoto,
  back: VisionPhoto,
): Promise<RegistrationDraft> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    throw new RegistrationError("Задайте XAI_API_KEY на сервере автомобилей", 500);
  }
  let response: Response;
  try {
    response = await fetch(XAI_RESPONSES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: VISION_MODEL,
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: "Лицевая сторона dowód rejestracyjny." },
              { type: "input_image", image_url: dataUrl(front), detail: "high" },
              { type: "input_text", text: "Оборотная сторона dowód rejestracyjny." },
              { type: "input_image", image_url: dataUrl(back), detail: "high" },
              { type: "input_text", text: PROMPT },
            ],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "polish_registration",
            strict: true,
            schema: SCHEMA,
          },
        },
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new RegistrationError("Не удалось связаться с моделью распознавания", 502);
  }
  if (!response.ok) {
    throw new RegistrationError("Модель не смогла прочитать техпаспорт", 502);
  }
  const payload = (await response.json().catch(() => null)) as unknown;
  const text = outputText(payload);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new RegistrationError("Не удалось разобрать ответ распознавания", 502);
  }
  return draftFromModel(parsed);
}
