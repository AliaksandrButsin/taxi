import { execFile } from "child_process";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

const VISION_MODEL = process.env.XAI_VISION_MODEL ?? "grok-4.7";
const CLASSIFY_MODEL = process.env.XAI_CLASSIFY_MODEL ?? VISION_MODEL;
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

export const DOCUMENT_KINDS = ["permanent", "temporary"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DIFFERENT_VEHICLE_ERROR =
  "Документы относятся к разным автомобилям. VIN или регистрационный номер не совпадают.";

export type RegistrationDraft = {
  documentKind: DocumentKind;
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
  /** B on a temporary certificate: date of first registration. */
  firstRegistrationDate: string;
  /** I: date of issue. */
  issueDate: string;
  /** H on a temporary certificate: valid until. */
  validUntil: string;
  issuingAuthority: string;
  blankNumber: string;
  fuel: string;
  massNotes: string;
  vehicleUse: VehicleUse;
  twoOwners: boolean;
};

export type VehicleIdentity = {
  vin: string;
  registrationNumber: string;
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
    "documentKind",
    "firstRegistrationDate",
    "issueDate",
    "validUntil",
    "issuingAuthority",
    "blankNumber",
    "fuel",
    "massNotes",
  ],
  properties: {
    documentKind: {
      type: "string",
      description: "permanent, temporary, or unknown",
    },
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
    taxi: { type: "boolean", description: "True only when the document shows the word TAXI" },
    firstRegistrationDate: { type: "string", description: "Temporary field B, as printed, or empty" },
    issueDate: { type: "string", description: "Field I, as printed, or empty" },
    validUntil: { type: "string", description: "Temporary field H, as printed, or empty" },
    issuingAuthority: { type: "string", description: "Organ wydający, or empty" },
    blankNumber: {
      type: "string",
      description: "Seria and number printed on this side only, such as SERIA DR/BAT 3982363 or SERIA PC/AAL 7005074, else empty",
    },
    fuel: { type: "string", description: "Fuel note such as GAZ-LPG, or empty" },
    massNotes: { type: "string", description: "F.1, F.2, G if printed, or empty" },
  },
} as const;

const IDENTITY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["vehicleDocument", "vin", "registrationNumber"],
  properties: {
    vehicleDocument: {
      type: "boolean",
      description: "True only when the image is a vehicle registration or another document that prints a VIN or a Polish plate",
    },
    vin: { type: "string", description: "VIN if printed, else empty" },
    registrationNumber: { type: "string", description: "Field A or another printed plate, else empty" },
  },
} as const;

export const DIFFERENT_SIDES_ERROR = "Загружены стороны разных документов. Проверьте фото";
export const BLANK_UNREADABLE_ERROR =
  "Не удалось прочитать серию и номер бланка на одной из сторон. Переснимите фото.";

const PROMPT = `На фото одна сторона польского техпаспорта: лицевая или оборотная. Второй стороны на этом фото нет.
Сначала определи вид:
- permanent: постоянный dowód rejestracyjny.
- temporary: временный техпаспорт (pozwolenie czasowe / temporary registration certificate).
- unknown: по этой стороне вид не определить или это не техпаспорт.
Ничего не выдумывай и не переноси поля, которых на этой стороне не видно.
Серия и номер бланка напечатаны на каждой стороне одного и того же бланка. Примеры: SERIA DR/BAT 3982363, SERIA DR/BAV 2233412, SERIA PC/AAL 7005074. Верни blankNumber только с этой фотографии, вместе со словом SERIA, если оно видно. Если серию не прочитать — пустая строка.
Остальные поля — только если они напечатаны на этой стороне, иначе пустая строка:
- registrationNumber: поле A, например BIA 5420F.
- vin: поле E, без пробелов, например JTHKD5BH102037462.
- make: D.1. vehicleType: D.2, пустая строка если в клетке только прочерки. model: D.3.
- year: ROK PRODUKCJI, четыре цифры.
- firstRegistrationDate: поле B. issueDate: поле I. validUntil: поле H.
- issuingAuthority: орган выдачи.
- ownerName и pesel: на постоянном техпаспорте C.1.1 и C.1.2 (C.1.2 — PESEL) на лицевой стороне. На временном C.1.1 и C.1.2 — фамилия и имя на обороте, PESEL только если отдельно видны 11 цифр.
- postalCode, city, street, building: адрес C.1.3 или адрес на обороте временного бланка.
- secondOwnerName, secondPesel, secondPostalCode, secondCity, secondStreet, secondBuilding: C.2, иначе пустые строки.
- fuel: отметка вроде GAZ-LPG. massNotes: F.1, F.2 и G одной строкой.
- taxi: true только если на этой стороне есть слово TAXI. Иначе false.
- documentKind: permanent, temporary или unknown.`;

export const CAR_PLATE_MISSING_ERROR =
  "На фото автомобиля не виден регистрационный номер. Загрузите фото, где номер читается.";
export const CAR_PLATE_MISMATCH_ERROR =
  "Номер на фото автомобиля не совпадает с номером в техпаспорте";
export const REGISTRATION_CONFLICT_ERROR = "Данные в техпаспорте не соответствуют друг другу";
export const ID_SIDES_ERROR = "Фото паспорта/ID не относятся к одному документу";
export const OWNER_MISMATCH_ERROR = "Владелец в техпаспорте не совпадает с данными паспорта/ID";

const CAR_PLATE_PROMPT = `Это фотография автомобиля.
Если виден регистрационный номер, верни vehicleDocument true и registrationNumber.
VIN заполняй только если он реально виден, иначе пустая строка.
Если номера не видно, верни vehicleDocument false и пустые строки.
Ничего не выдумывай.`;

export const UPLOAD_KINDS = ["registration", "identity", "car", "unknown"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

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
          index: { type: "string" },
          kind: { type: "string", description: "registration, identity, car, or unknown" },
        },
      },
    },
  },
} as const;

const CLASSIFY_PROMPT = `Файлы пронумерованы с нуля в том порядке, в котором показаны.
Для каждого файла верни index и kind:
- registration: сторона польского техпаспорта, постоянного dowód rejestracyjny или временного pozwolenie czasowe.
- identity: паспорт или ID-карта человека.
- car: фотография автомобиля. Номер может быть виден, но это не документ.
- unknown: ничего из этого.
Не путай техпаспорт с паспортом человека. Ничего не выдумывай: если вид неясен, kind = unknown.`;

const IDENTITY_PROMPT = `Это дополнительный документ к польскому автомобилю.
Если на нём напечатаны VIN или регистрационный номер, верни vehicleDocument true и эти значения.
Если это не документ автомобиля или на нём нет ни VIN, ни номера — vehicleDocument false и пустые строки.
Ничего не выдумывай.`;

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

export function normalizeVin(value: string): string {
  const vin = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-HJ-NPR-Z0-9]{11,17}$/.test(vin)) {
    return "";
  }
  return vin;
}

export function normalizePlate(value: string): string {
  const plate = registrationKey(value);
  return plate.length >= 4 && plate.length <= 8 ? plate : "";
}

/** Comparable seria + number. Ignores the word SERIA, spaces and slashes. */
export function blankKey(value: string): string {
  const key = value.toUpperCase().replace(/SERIA/g, "").replace(/[^A-Z0-9]/g, "");
  return key.length >= 6 ? key : "";
}

function displayBlank(value: string): string {
  return clean(value).toUpperCase().replace(/\s*\/\s*/g, "/");
}

function documentKindOf(value: unknown): DocumentKind | "unknown" {
  const kind = clean(value).toLowerCase();
  if (kind === "temporary" || kind.includes("czasow") || kind.includes("pozwol")) {
    return "temporary";
  }
  if (kind === "permanent" || kind.includes("dowod") || kind.includes("dowód") || kind === "stal") {
    return "permanent";
  }
  return "unknown";
}

function isoDate(value: unknown): string {
  const text = clean(value);
  const iso = text.match(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/);
  if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12 && Number(iso[3]) >= 1 && Number(iso[3]) <= 31) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const printed = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d{2})\b/);
  if (!printed) {
    return "";
  }
  const day = printed[1].padStart(2, "0");
  const month = printed[2].padStart(2, "0");
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) {
    return "";
  }
  return `${printed[3]}-${month}-${day}`;
}

function ownerAndPesel(kind: DocumentKind | "unknown", ownerName: string, peselRaw: string): {
  ownerName: string;
  pesel: string;
} {
  const compact = peselRaw.replace(/\s+/g, "");
  if (/^\d{11}$/.test(compact)) {
    return { ownerName, pesel: compact };
  }
  if (kind === "temporary" && /[A-Za-zÀ-ž]/.test(compact)) {
    const given = meaningful(compact);
    if (given && !ownerName.toLocaleLowerCase("pl").includes(given.toLocaleLowerCase("pl"))) {
      return { ownerName: [ownerName, given].filter((part) => part.length > 0).join(" "), pesel: "" };
    }
  }
  return { ownerName, pesel: "" };
}

/** Rejects when two non-empty VIN or plate readings belong to different vehicles. */
export function assertSameVehicle(items: VehicleIdentity[]): void {
  const vins = new Set<string>();
  const plates = new Set<string>();
  for (const item of items) {
    const vin = normalizeVin(item.vin);
    const plate = normalizePlate(item.registrationNumber);
    if (vin) {
      vins.add(vin);
    }
    if (plate) {
      plates.add(plate);
    }
  }
  if (vins.size > 1 || plates.size > 1) {
    throw new RegistrationError(DIFFERENT_VEHICLE_ERROR, 400);
  }
}

type SideReading = {
  kind: DocumentKind | "unknown";
  year: string;
  ownerName: string;
  peselRaw: string;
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
  firstRegistrationDate: string;
  issueDate: string;
  validUntil: string;
  issuingAuthority: string;
  blankNumber: string;
  fuel: string;
  massNotes: string;
  taxi: boolean;
};

function prefer(primary: string, fallback: string): string {
  return primary.length > 0 ? primary : fallback;
}

function sideFromModel(raw: unknown): SideReading {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const firstRegistrationDate = isoDate(body.firstRegistrationDate);
  return {
    kind: documentKindOf(body.documentKind),
    year: yearText(clean(body.year)) || yearText(firstRegistrationDate),
    ownerName: clean(body.ownerName),
    peselRaw: clean(body.pesel),
    postalCode: clean(body.postalCode),
    city: clean(body.city),
    street: clean(body.street),
    building: clean(body.building),
    secondOwnerName: meaningful(body.secondOwnerName),
    secondPesel: /^\d{11}$/.test(meaningful(clean(body.secondPesel).replace(/\s+/g, "")))
      ? meaningful(clean(body.secondPesel).replace(/\s+/g, ""))
      : "",
    secondPostalCode: meaningful(body.secondPostalCode),
    secondCity: meaningful(body.secondCity),
    secondStreet: meaningful(body.secondStreet),
    secondBuilding: meaningful(body.secondBuilding),
    registrationNumber: normalizePlate(clean(body.registrationNumber)),
    make: clean(body.make),
    vehicleType: dashOnly(clean(body.vehicleType)) ? "" : clean(body.vehicleType),
    model: clean(body.model),
    vin: normalizeVin(clean(body.vin)),
    firstRegistrationDate,
    issueDate: isoDate(body.issueDate),
    validUntil: isoDate(body.validUntil),
    issuingAuthority: clean(body.issuingAuthority),
    blankNumber: clean(body.blankNumber),
    fuel: clean(body.fuel).slice(0, 40),
    massNotes: clean(body.massNotes).slice(0, 160),
    taxi: body.taxi === true,
  };
}

function resolveKind(front: SideReading, back: SideReading, key: string): DocumentKind | "unknown" {
  if (key.startsWith("PC")) {
    return "temporary";
  }
  if (key.startsWith("DR")) {
    return "permanent";
  }
  if (front.kind !== "unknown") {
    return front.kind;
  }
  return back.kind;
}

export function registrationPassLog(frontRaw: unknown, backRaw: unknown): { lines: string[]; failure: string } {
  const front = sideFromModel(frontRaw);
  const back = sideFromModel(backRaw);
  const frontBlank = blankKey(front.blankNumber);
  const backBlank = blankKey(back.blankNumber);
  const lineFor = (index: number, blankRaw: string, key: string, vin: string, plate: string) =>
    `Сторона ${index}: класс техпаспорт. MRZ: нет. Бланк «${blankRaw}». Ключ: ${key || "не извлечён"}. VIN: ${vin || "нет"}. Рег. номер: ${plate || "нет"}.`;
  const lines = [
    lineFor(1, front.blankNumber, frontBlank, front.vin, front.registrationNumber),
    lineFor(2, back.blankNumber, backBlank, back.vin, back.registrationNumber),
  ];
  let failure = "";
  if (!frontBlank || !backBlank) {
    failure = "ключ не извлечён";
  } else if (frontBlank !== backBlank) {
    failure = "бланки различаются";
  } else if (front.vin && back.vin && front.vin !== back.vin) {
    failure = "VIN не совпал";
  } else if (front.registrationNumber && back.registrationNumber && front.registrationNumber !== back.registrationNumber) {
    failure = "регистрационный номер не совпал";
  }
  lines.push(failure ? `Второй проход. Условие: ${failure}.` : "Второй проход. Условие: совпало.");
  return { lines, failure };
}

/** Reads both sides, keeps the pair only when the blank series and number match, and returns one draft. */
export function mergeRegistrationSides(frontRaw: unknown, backRaw: unknown): RegistrationDraft {
  const report = registrationPassLog(frontRaw, backRaw);
  const detail = report.lines.join(" ");
  if (report.failure === "ключ не извлечён") {
    throw new RegistrationError(`${BLANK_UNREADABLE_ERROR} ${detail}`, 422);
  }
  if (report.failure) {
    throw new RegistrationError(`${REGISTRATION_CONFLICT_ERROR}. Условие: ${report.failure}. ${detail}`, 400);
  }
  const front = sideFromModel(frontRaw);
  const back = sideFromModel(backRaw);
  const frontBlank = blankKey(front.blankNumber);
  const kind = resolveKind(front, back, frontBlank);
  if (kind === "unknown") {
    throw new RegistrationError(
      "Не удалось распознать техпаспорт. Нужен постоянный dowód rejestracyjny или временный pozwolenie czasowe.",
      422,
    );
  }
  const ownerSide = kind === "temporary" ? back : front;
  const ownerOther = kind === "temporary" ? front : back;
  const owner = ownerAndPesel(
    kind,
    prefer(ownerSide.ownerName, ownerOther.ownerName),
    prefer(ownerSide.peselRaw, ownerOther.peselRaw),
  );
  const draft: RegistrationDraft = {
    documentKind: kind,
    year: prefer(front.year, back.year),
    ownerName: owner.ownerName,
    pesel: owner.pesel,
    postalCode: prefer(ownerSide.postalCode, ownerOther.postalCode),
    city: prefer(ownerSide.city, ownerOther.city),
    street: prefer(ownerSide.street, ownerOther.street),
    building: prefer(ownerSide.building, ownerOther.building),
    secondOwnerName: prefer(front.secondOwnerName, back.secondOwnerName),
    secondPesel: prefer(front.secondPesel, back.secondPesel),
    secondPostalCode: prefer(front.secondPostalCode, back.secondPostalCode),
    secondCity: prefer(front.secondCity, back.secondCity),
    secondStreet: prefer(front.secondStreet, back.secondStreet),
    secondBuilding: prefer(front.secondBuilding, back.secondBuilding),
    registrationNumber: prefer(front.registrationNumber, back.registrationNumber),
    make: prefer(front.make, back.make),
    vehicleType: prefer(front.vehicleType, back.vehicleType),
    model: prefer(front.model, back.model),
    vin: prefer(front.vin, back.vin),
    firstRegistrationDate: prefer(front.firstRegistrationDate, back.firstRegistrationDate),
    issueDate: prefer(front.issueDate, back.issueDate),
    validUntil: prefer(front.validUntil, back.validUntil),
    issuingAuthority: prefer(front.issuingAuthority, back.issuingAuthority),
    blankNumber: displayBlank(front.blankNumber).slice(0, 40),
    fuel: prefer(back.fuel, front.fuel),
    massNotes: prefer(back.massNotes, front.massNotes),
    vehicleUse: front.taxi || back.taxi ? "Такси" : "Авто для регистрации в такси",
    twoOwners: false,
  };
  draft.twoOwners = ownersDiffer(draft);
  if (!draft.vin || !draft.registrationNumber) {
    throw new RegistrationError(
      "Не удалось прочитать VIN и регистрационный номер. Загрузите обе стороны постоянного или временного техпаспорта.",
      422,
    );
  }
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
  documentKind: 16,
  firstRegistrationDate: 32,
  issueDate: 32,
  validUntil: 32,
  issuingAuthority: 160,
  blankNumber: 40,
  fuel: 40,
  massNotes: 160,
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
  const vin = normalizeVin(readField(fields, "vin"));
  const registrationNumber = normalizePlate(readField(fields, "registrationNumber"));
  if (!vin || !registrationNumber) {
    throw new RegistrationError("Укажите VIN и регистрационный номер одного автомобиля", 400);
  }
  const draft: RegistrationDraft = {
    documentKind: "permanent",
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
    registrationNumber,
    make: readField(fields, "make"),
    vehicleType: dashOnly(readField(fields, "vehicleType")) ? "" : readField(fields, "vehicleType"),
    model: readField(fields, "model"),
    vin,
    firstRegistrationDate: "",
    issueDate: "",
    validUntil: "",
    issuingAuthority: "",
    blankNumber: "",
    fuel: "",
    massNotes: "",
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
    registrationNumber: draft.registrationNumber,
    make: requiredOrUnrecognized(draft.make),
    vehicleType: emptyToNull(draft.vehicleType),
    model: requiredOrUnrecognized(draft.model),
    vin: draft.vin,
    vehicleUse: draft.vehicleUse,
    twoOwners: ownersDiffer(draft),
  };
}

export type VisionPhoto = {
  bytes: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
};

function dataUrl(photo: VisionPhoto): string {
  return `data:${photo.mediaType};base64,${photo.bytes.toString("base64")}`;
}

function execFileAsync(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

/** Re-encode to a modest JPEG so a phone photo the model cannot open still can be read. */
async function prepareVisionPhoto(photo: VisionPhoto, maxEdge = 1600): Promise<VisionPhoto> {
  const dir = await mkdtemp(join(tmpdir(), "taxi-doc-"));
  const input = join(dir, "source");
  const output = join(dir, "prepared.jpg");
  try {
    await writeFile(input, photo.bytes);
    const info = await execFileAsync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", input]);
    const width = Number(/pixelWidth: (\d+)/.exec(info)?.[1] ?? "0");
    const height = Number(/pixelHeight: (\d+)/.exec(info)?.[1] ?? "0");
    const args = ["-s", "format", "jpeg", "-s", "formatOptions", "80"];
    if (Math.max(width, height) > maxEdge) {
      args.push("-Z", String(maxEdge));
    }
    args.push(input, "--out", output);
    await execFileAsync("sips", args);
    const bytes = await readFile(output);
    if (bytes.length < 32 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return photo;
    }
    return { bytes, mediaType: "image/jpeg" };
  } catch {
    return photo;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function providerFailure(status: number, code: string): string {
  console.error(`recognition provider status=${status} code=${code || "none"}`);
  if (code === "invalid_image") {
    return "Не удалось прочитать фото. Загрузите снимок JPEG или PNG, где документ целиком и без сильного блика.";
  }
  if (status === 429) {
    return "Сервис распознавания занят. Повторите через минуту.";
  }
  if (status === 401 || status === 403) {
    return "Сервис распознавания недоступен. Проверьте лимит запросов.";
  }
  if (status >= 500) {
    return "Сервис распознавания не ответил. Повторите ещё раз.";
  }
  return "Модель не смогла прочитать документ";
}

async function providerDetail(response: Response): Promise<{ status: number; code: string }> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as { code?: unknown; error?: unknown };
    if (typeof body.code === "string") {
      return { status: response.status, code: body.code.slice(0, 80) };
    }
    if (body.error && typeof body.error === "object") {
      const code = (body.error as { code?: unknown }).code;
      if (typeof code === "string") {
        return { status: response.status, code: code.slice(0, 80) };
      }
    }
  } catch {
    return { status: response.status, code: "" };
  }
  return { status: response.status, code: "" };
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

function abortExplanation(signal: AbortSignal | undefined, timeoutMs: number): string {
  if (signal?.aborted) {
    const reason = signal.reason;
    if (reason instanceof Error && reason.message.trim().length > 0) {
      return reason.message;
    }
    if (typeof reason === "string" && reason.trim().length > 0) {
      return reason;
    }
    return "Сканирование остановлено: браузер прервал запрос до ответа модели. Так бывает, если нажата «Остановить» или страница была закрыта.";
  }
  const seconds = Math.round(timeoutMs / 1000);
  return `Модель не ответила за ${seconds} с. Проверка остановлена, чтобы не ждать дольше. Можно загрузить фото меньшего размера и запустить скан ещё раз.`;
}

function combineSignals(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  const abort = () => controller.abort();
  for (const signal of signals) {
    if (signal.aborted) {
      abort();
      return controller.signal;
    }
    signal.addEventListener("abort", abort, { once: true });
  }
  return controller.signal;
}

async function askModel(
  content: Array<Record<string, unknown>>,
  schema: object,
  name: string,
  options: { signal?: AbortSignal; timeoutMs?: number; model?: string } = {},
): Promise<unknown> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    throw new RegistrationError("Задайте XAI_API_KEY на сервере автомобилей", 500);
  }
  const timeoutMs = options.timeoutMs ?? 90_000;
  const unlimited = timeoutMs === 0;
  const timed = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const elapsed = unlimited
    ? null
    : new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timed.abort();
          reject(new RegistrationError(abortExplanation(options.signal, timeoutMs), 499));
        }, timeoutMs);
      });
  const signal = !unlimited && (options.signal || timed.signal)
    ? options.signal
      ? combineSignals([options.signal, timed.signal])
      : timed.signal
    : options.signal;
  const request = (async () => {
    let response: Response;
    try {
      response = await fetch(XAI_RESPONSES_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: options.model ?? VISION_MODEL,
          input: [{ role: "user", content }],
          text: {
            format: {
              type: "json_schema",
              name,
              strict: true,
              schema,
            },
          },
        }),
        signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new RegistrationError(abortExplanation(options.signal, timeoutMs), 499);
      }
      throw new RegistrationError("Не удалось связаться с моделью распознавания", 502);
    }
    if (!response.ok) {
      const detail = await providerDetail(response);
      throw new RegistrationError(providerFailure(detail.status, detail.code), 502);
    }
    const payload = (await response.json().catch(() => null)) as unknown;
    const text = outputText(payload);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new RegistrationError("Не удалось разобрать ответ распознавания", 502);
    }
  })();
  request.catch(() => undefined);
  try {
    return elapsed ? await Promise.race([request, elapsed]) : await request;
  } finally {
    clearTimeout(timer);
  }
}

/** Cheap vision read: low detail, class-sized answer, shorter wait. */
export async function completeVision(input: {
  photo: VisionPhoto;
  prompt: string;
  schema: object;
  name: string;
  signal?: AbortSignal;
  detail?: "low" | "high";
  timeoutMs?: number;
}): Promise<Record<string, unknown>> {
  const prepared = await prepareVisionPhoto(input.photo, input.detail === "high" ? 1600 : 1280);
  const parsed = await askModel(
    [
      { type: "input_image", image_url: dataUrl(prepared), detail: input.detail ?? "low" },
      { type: "input_text", text: input.prompt },
    ],
    input.schema,
    input.name,
    { signal: input.signal, timeoutMs: input.timeoutMs ?? 40_000, model: CLASSIFY_MODEL },
  );
  return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
}

async function recognizeSide(photo: VisionPhoto, label: string): Promise<unknown> {
  return askModel(
    [
      { type: "input_text", text: label },
      { type: "input_image", image_url: dataUrl(photo), detail: "high" },
      { type: "input_text", text: PROMPT },
    ],
    SCHEMA,
    "registration_side",
  );
}

export async function recognizePolishRegistration(
  front: VisionPhoto,
  back: VisionPhoto,
): Promise<RegistrationDraft> {
  const [preparedFront, preparedBack] = await Promise.all([
    prepareVisionPhoto(front),
    prepareVisionPhoto(back),
  ]);
  const [frontParsed, backParsed] = await Promise.all([
    recognizeSide(preparedFront, "Одна сторона техпаспорта. Не решай заранее, лицевая она или оборотная."),
    recognizeSide(preparedBack, "Другая сторона того же техпаспорта. Не решай заранее, лицевая она или оборотная."),
  ]);
  return mergeRegistrationSides(frontParsed, backParsed);
}

export function normalizeUploadKind(value: unknown): UploadKind {
  const text = clean(value).toLowerCase();
  if (text === "registration" || text === "identity" || text === "car" || text === "unknown") {
    return text;
  }
  if (text.includes("техпас") || text.includes("rejestr") || text.includes("pozwol")) {
    return "registration";
  }
  if (text.includes("паспорт") || text.includes("paszport") || text.includes("tozsamo") || text.includes("tożsamo")) {
    return "identity";
  }
  if (text.includes("авто") || text.includes("samoch") || text.includes("pojazd")) {
    return "car";
  }
  return "unknown";
}

export function plateCheck(expectedPlate: string, plates: string[]): "ok" | "missing" | "mismatch" {
  if (plates.length === 0) {
    return "missing";
  }
  return plates.some((plate) => plate !== expectedPlate) ? "mismatch" : "ok";
}

async function classifyOne(photo: VisionPhoto): Promise<UploadKind> {
  const prepared = await prepareVisionPhoto(photo);
  const parsed = await askModel(
    [
      { type: "input_text", text: "Файл 0." },
      { type: "input_image", image_url: dataUrl(prepared), detail: "low" },
      { type: "input_text", text: CLASSIFY_PROMPT },
    ],
    CLASSIFY_SCHEMA,
    "upload_kinds",
  );
  const files =
    parsed && typeof parsed === "object" && Array.isArray((parsed as { files?: unknown }).files)
      ? (parsed as { files: unknown[] }).files
      : [];
  const first = files.find((file) => file && typeof file === "object");
  if (!first || typeof first !== "object") {
    return "unknown";
  }
  return normalizeUploadKind((first as { kind?: unknown }).kind);
}

export async function classifyUploads(photos: VisionPhoto[]): Promise<UploadKind[]> {
  const { ADD_CAR_CLASSES, screenUploads, uploadKindOf } = await import("./document-agent");
  const screen = await screenUploads(photos, ADD_CAR_CLASSES);
  return screen.files.map((file) => uploadKindOf(file.documentClass));
}

export async function readCarPhotoPlates(photos: VisionPhoto[]): Promise<string[]> {
  const plates: string[] = [];
  for (const photo of photos) {
    const prepared = await prepareVisionPhoto(photo);
    const parsed = await askModel(
      [
        { type: "input_image", image_url: dataUrl(prepared), detail: "high" },
        { type: "input_text", text: CAR_PLATE_PROMPT },
      ],
      IDENTITY_SCHEMA,
      "car_plate",
    );
    const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    if (body.vehicleDocument !== true) {
      continue;
    }
    const plate = normalizePlate(clean(body.registrationNumber));
    if (plate) {
      plates.push(plate);
    }
  }
  return plates;
}

export async function assertCarPhotoPlates(expectedPlate: string, photos: VisionPhoto[]): Promise<void> {
  const plates = await readCarPhotoPlates(photos);
  const result = plateCheck(expectedPlate, plates);
  if (result === "missing") {
    throw new RegistrationError(CAR_PLATE_MISSING_ERROR, 422);
  }
  if (result === "mismatch") {
    const different = plates.filter((plate) => plate !== expectedPlate);
    throw new RegistrationError(
      `${CAR_PLATE_MISMATCH_ERROR}. В техпаспорте: ${expectedPlate}. На фото: ${different.join(", ")}.`,
      400,
    );
  }
}

const HOLDER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["documentNumber", "surname", "givenNames"],
  properties: {
    documentNumber: { type: "string", description: "Passport or ID number printed on this side, else empty" },
    surname: { type: "string", description: "Surname on this side, else empty" },
    givenNames: { type: "string", description: "Given names on this side, else empty" },
  },
} as const;

const HOLDER_PROMPT = `Это одна сторона польского паспорта или ID-карты (dowód osobisty).
Верни только то, что напечатано на этом фото. Ничего не выдумывай.
- documentNumber: номер документа на этой стороне, включая номер из MRZ, если он виден. Иначе пустая строка.
- surname: фамилия. givenNames: имена.
Если поля нет на этой стороне, верни пустую строку.`;

export type IdentityReading = {
  documentNumber: string;
  fullName: string;
};

function foldName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/gi, "l")
    .toLocaleLowerCase("pl");
}

function nameTokens(value: string): string[] {
  return foldName(value)
    .split(/[^a-z]+/)
    .filter((token) => token.length >= 2);
}

export function identityNumberKey(value: string): string {
  const key = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return key.length >= 5 ? key : "";
}

/** Letters and digits only. A single trailing MRZ check digit does not make two numbers different. */
export function sameDocumentNumber(left: string, right: string): boolean {
  const a = left.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const b = right.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (a.length < 5 || b.length < 5) {
    return false;
  }
  if (a === b) {
    return true;
  }
  const extraDigit = (longer: string, shorter: string) =>
    longer.length === shorter.length + 1 && longer.startsWith(shorter) && /\d$/.test(longer);
  return extraDigit(a, b) || extraDigit(b, a);
}

export type MrzCut = {
  raw: string;
  format: "td1" | "td3" | "";
  found: boolean;
  checkOk: boolean;
  position: number;
  length: number;
  withCheck: string;
  number: string;
  checkDigit: string;
  expectedCheck: string;
};

export type ResidenceMrzCut = MrzCut;

/** ICAO 9303 check digit: weights 7, 3, 1 and A=10 … Z=35, filler < = 0. */
export function icaoCheckDigit(body: string): string {
  const weights = [7, 3, 1];
  let sum = 0;
  const text = body.toUpperCase();
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    let value = -1;
    if (char >= "0" && char <= "9") {
      value = char.charCodeAt(0) - 48;
    } else if (char >= "A" && char <= "Z") {
      value = char.charCodeAt(0) - 55;
    } else if (char === "<") {
      value = 0;
    }
    if (value < 0) {
      return "";
    }
    sum += value * weights[index % 3];
  }
  return String(sum % 10);
}

function mrzLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.toUpperCase().replace(/[^A-Z0-9<]/g, ""))
    .filter((line) => line.length >= 10);
}

function emptyMrz(raw: string): MrzCut {
  return {
    raw,
    format: "",
    found: false,
    checkOk: false,
    position: 0,
    length: 0,
    withCheck: "",
    number: "",
    checkDigit: "",
    expectedCheck: "",
  };
}

function cutAt(line: string, format: "td1" | "td3", body: string, check: string, position: number): MrzCut {
  const expected = icaoCheckDigit(body);
  return {
    raw: line,
    format,
    found: body.length === 9 && check.length === 1,
    checkOk: expected.length === 1 && expected === check,
    position,
    length: 9,
    withCheck: `${body}${check}`.replace(/</g, ""),
    number: body.replace(/</g, ""),
    checkDigit: check,
    expectedCheck: expected,
  };
}

/**
 * Document number from a raw MRZ.
 * TD1 (Karta pobytu, dowód, residence permits): after the 2-character document code
 * and the 3-letter country code, characters 6–14 are the number and 15 is the check digit.
 * TD3 (passport): characters 1–9 of the second line are the number and 10 is the check digit.
 */
export function parseMrz(raw: string): MrzCut {
  const lines = mrzLines(raw);
  let failed: MrzCut | null = null;
  for (const line of lines) {
    if (line.length < 15 || !/^[IAC][A-Z<][A-Z]{3}/.test(line)) {
      continue;
    }
    const cut = cutAt(line.slice(0, 30), "td1", line.slice(5, 14), line.slice(14, 15), 6);
    if (cut.checkOk) {
      return cut;
    }
    failed = cut;
  }
  for (const line of lines) {
    if (line.startsWith("P") || /^[IAC][A-Z<][A-Z]{3}/.test(line) || line.length < 10) {
      continue;
    }
    const check = line.slice(9, 10);
    if (!/^\d$/.test(check)) {
      continue;
    }
    const cut = cutAt(line.slice(0, 44), "td3", line.slice(0, 9), check, 1);
    if (cut.checkOk) {
      return cut;
    }
    if (!failed) {
      failed = cut;
    }
  }
  return failed ?? emptyMrz(lines[0]?.slice(0, 44) ?? "");
}

export function cutResidenceMrz(raw: string): MrzCut {
  const cut = parseMrz(raw);
  return cut.format === "td1" ? cut : emptyMrz(cut.raw);
}

function numberWithVerifiedCheck(key: string): string {
  if (key.length === 10 && icaoCheckDigit(key.slice(0, 9)) === key.slice(9)) {
    return key.slice(0, 9);
  }
  return "";
}

/** Document number from a residence-card MRZ value, without the trailing check digit. */
export function residenceMrzNumber(value: string): string {
  const cut = parseMrz(value);
  if (cut.found) {
    return cut.checkOk ? cut.number : "";
  }
  const key = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return numberWithVerifiedCheck(key) || key;
}

/** Document number from a Polish identity-card MRZ value, without the trailing check digit. */
export function identityMrzNumber(value: string): string {
  const cut = parseMrz(value);
  if (cut.found) {
    return cut.checkOk ? cut.number : "";
  }
  const key = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return numberWithVerifiedCheck(key) || key;
}

/** Surname tokens must match. When both sides have a given name, one given name must match too. */
export function namesMatch(left: string, right: string): boolean {
  const leftTokens = nameTokens(left);
  const rightTokens = nameTokens(right);
  if (leftTokens.length === 0 || rightTokens.length === 0) {
    return false;
  }
  const leftSurname = leftTokens.reduce((longest, token) => (token.length > longest.length ? token : longest));
  const rightSurname = rightTokens.reduce((longest, token) => (token.length > longest.length ? token : longest));
  if (leftSurname !== rightSurname) {
    return false;
  }
  if (leftTokens.length === 1 || rightTokens.length === 1) {
    return true;
  }
  const rightGiven = new Set(rightTokens.filter((token) => token !== rightSurname));
  return leftTokens.some((token) => token !== leftSurname && rightGiven.has(token));
}

export function sameIdentityDocument(numbers: string[]): "ok" | "missing" | "mismatch" {
  const keys = numbers.map(identityNumberKey);
  if (keys.some((key) => key.length === 0)) {
    return "missing";
  }
  const [first] = keys;
  return keys.every((key) => sameDocumentNumber(first, key)) ? "ok" : "mismatch";
}

export async function readIdentityDocument(photo: VisionPhoto): Promise<IdentityReading> {
  const prepared = await prepareVisionPhoto(photo);
  const parsed = await askModel(
    [
      { type: "input_image", image_url: dataUrl(prepared), detail: "high" },
      { type: "input_text", text: HOLDER_PROMPT },
    ],
    HOLDER_SCHEMA,
    "identity_holder",
  );
  const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  return {
    documentNumber: clean(body.documentNumber),
    fullName: [clean(body.surname), clean(body.givenNames)].filter((part) => part.length > 0).join(" "),
  };
}

export async function assertIdentityDocuments(ownerName: string, photos: VisionPhoto[]): Promise<void> {
  if (photos.length === 0) {
    throw new RegistrationError("Нужен паспорт или ID владельца", 400);
  }
  const readings: IdentityReading[] = [];
  for (const photo of photos) {
    readings.push(await readIdentityDocument(photo));
  }
  if (readings.length > 1) {
    const compared = sameIdentityDocument(readings.map((reading) => reading.documentNumber));
    if (compared === "missing") {
      throw new RegistrationError(
        "Не удалось прочитать номер паспорта/ID на одной из сторон. Переснимите фото.",
        422,
      );
    }
    if (compared === "mismatch") {
      throw new RegistrationError(`${ID_SIDES_ERROR}. Номер документа на фотографиях различается.`, 400);
    }
  }
  const identityName = readings
    .map((reading) => reading.fullName)
    .filter((name) => name.length > 0)
    .join(" ");
  if (nameTokens(ownerName).length === 0 || nameTokens(identityName).length === 0) {
    throw new RegistrationError("Не удалось прочитать ФИО владельца в техпаспорте или в паспорте/ID.", 422);
  }
  if (!namesMatch(ownerName, identityName)) {
    throw new RegistrationError(
      `${OWNER_MISMATCH_ERROR}. В техпаспорте: ${clean(ownerName)}. В паспорте/ID: ${clean(identityName)}.`,
      400,
    );
  }
}

/** Reads VIN and plate from extra uploads. Images without either value are ignored. */
export async function recognizeExtraDocuments(photos: VisionPhoto[]): Promise<VehicleIdentity[]> {
  const found: VehicleIdentity[] = [];
  for (const photo of photos) {
    const parsed = await askModel(
      [
        { type: "input_image", image_url: dataUrl(photo), detail: "high" },
        { type: "input_text", text: IDENTITY_PROMPT },
      ],
      IDENTITY_SCHEMA,
      "vehicle_identity",
    );
    const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    if (body.vehicleDocument !== true) {
      continue;
    }
    const identity = {
      vin: clean(body.vin),
      registrationNumber: clean(body.registrationNumber),
    };
    if (!normalizeVin(identity.vin) && !normalizePlate(identity.registrationNumber)) {
      throw new RegistrationError(
        "Не удалось прочитать VIN или регистрационный номер на дополнительном документе",
        422,
      );
    }
    found.push(identity);
  }
  return found;
}
