import {
  CLASS_LABEL,
  describeSide,
  DIFFERENT_SIDES,
  matchDocumentSides,
  SAME_SIDES,
  UNKNOWN_FORMAT,
  type DocumentClass,
  type ScreenedFile,
} from "./document-agent";
import {
  completeVision,
  namesMatch,
  parseMrz,
  RegistrationError,
  sameDocumentNumber,
  type VisionPhoto,
} from "./registration-recognition";
import { canonicalDate } from "./verification-decision";

const SHEET_TIMEOUT_MS = 0;

const CLASSES = [
  "czasowy_pobyt",
  "dowod_osobisty",
  "passport_rb",
  "passport_ukr",
  "passport_pl",
  "id_card",
  "tech_passport",
  "tech_passport_temp",
  "company_doc",
  "car_photo",
  "unknown",
] as const;

const SHEET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "class",
    "side",
    "mrz_raw",
    "document_number",
    "surname",
    "given_names",
    "birth_date",
    "sex",
    "nationality",
    "expiry_date",
    "issue_date",
    "issuing_authority",
    "pesel",
    "blank_series",
    "vin",
    "registration_number",
    "company_name",
    "nip",
    "krs",
    "confidence",
  ],
  properties: {
    class: { type: "string", enum: CLASSES },
    side: { anyOf: [{ type: "string", enum: ["front", "back"] }, { type: "null" }] },
    mrz_raw: { anyOf: [{ type: "string" }, { type: "null" }] },
    document_number: { anyOf: [{ type: "string" }, { type: "null" }] },
    surname: { anyOf: [{ type: "string" }, { type: "null" }] },
    given_names: { anyOf: [{ type: "string" }, { type: "null" }] },
    birth_date: { anyOf: [{ type: "string" }, { type: "null" }] },
    sex: { anyOf: [{ type: "string", enum: ["M", "F", "K"] }, { type: "null" }] },
    nationality: { anyOf: [{ type: "string" }, { type: "null" }] },
    expiry_date: { anyOf: [{ type: "string" }, { type: "null" }] },
    issue_date: { anyOf: [{ type: "string" }, { type: "null" }] },
    issuing_authority: { anyOf: [{ type: "string" }, { type: "null" }] },
    pesel: { anyOf: [{ type: "string" }, { type: "null" }] },
    blank_series: { anyOf: [{ type: "string" }, { type: "null" }] },
    vin: { anyOf: [{ type: "string" }, { type: "null" }] },
    registration_number: { anyOf: [{ type: "string" }, { type: "null" }] },
    company_name: { anyOf: [{ type: "string" }, { type: "null" }] },
    nip: { anyOf: [{ type: "string" }, { type: "null" }] },
    krs: { anyOf: [{ type: "string" }, { type: "null" }] },
    confidence: { type: "number" },
  },
} as const;

const SHEET_PROMPT = `Проанализируй фото документа и верни строго один JSON без пояснений и без markdown.

Правила:
- class выбирай только из списка: czasowy_pobyt, dowod_osobisty, passport_rb, passport_ukr, passport_pl, id_card, tech_passport, tech_passport_temp, company_doc, car_photo, unknown.
- side: "front" или "back", если очевидно. Иначе null.
- mrz_raw: полная сырая машиночитаемая зона как есть (с символами <), если она есть. Иначе null.
- document_number: номер документа без контрольной цифры. Для MRZ бери правильные 9 символов.
- Даты в формате YYYY-MM-DD.
- Если поле не видно или не применимо — ставь null.
- confidence: число от 0 до 1, насколько уверен в классе и ключевых полях.

Верни только JSON.`;

const SHORT_CLASS: Record<string, DocumentClass> = {
  czasowy_pobyt: "residence",
  dowod_osobisty: "identity_card",
  passport_rb: "passport_by",
  passport_ukr: "passport_ua",
  passport_pl: "passport_pl",
  id_card: "id",
  tech_passport: "registration",
  tech_passport_temp: "registration_temporary",
  company_doc: "company",
  car_photo: "car_photo",
  unknown: "unknown",
};

export type StructuredShot = {
  index: number;
  documentClass: DocumentClass;
  side: "front" | "back" | "";
  mrzRaw: string;
  documentNumber: string;
  surname: string;
  givenNames: string;
  birthDate: string;
  sex: string;
  nationality: string;
  expiryDate: string;
  issueDate: string;
  issuingAuthority: string;
  pesel: string;
  blankSeries: string;
  vin: string;
  registrationNumber: string;
  companyName: string;
  nip: string;
  krs: string;
  confidence: number;
};

export type StructuredReading = {
  documentClass: DocumentClass;
  sideMessage: string;
  shots: StructuredShot[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isoDate(value: unknown): string {
  const raw = text(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }
  const dotted = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(raw);
  return dotted ? `${dotted[3]}-${dotted[2]}-${dotted[1]}` : "";
}

function letters(value: unknown, length: number): string {
  const key = text(value).toUpperCase().replace(/[^A-Z]/g, "");
  return key.length === length ? key : "";
}

function sexOf(value: unknown): string {
  const token = text(value).toUpperCase();
  if (token === "M" || token === "F" || token === "K") {
    return token;
  }
  return "";
}

function sexKey(value: string): "f" | "m" | "" {
  if (value === "K" || value === "F") {
    return "f";
  }
  if (value === "M") {
    return "m";
  }
  return "";
}

function blankKey(value: string): string {
  const key = value.toUpperCase().replace(/SERIA/g, "").replace(/[^A-Z0-9]/g, "");
  return key.length >= 6 ? key : "";
}

function modelNumber(value: unknown): string {
  const key = text(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z]{2}\d{8}$/.test(key) || /^[A-Z]{3}\d{7}$/.test(key)) {
    return key.slice(0, -1);
  }
  return key.length >= 5 ? key : "";
}

function asClass(value: unknown): DocumentClass {
  const token = text(value).toLowerCase();
  return SHORT_CLASS[token] ?? "unknown";
}

function secondsSince(started: number): number {
  return Math.round((Date.now() - started) / 1000);
}

function sideLabel(side: StructuredShot["side"]): string {
  if (side === "front") {
    return "лицевая";
  }
  if (side === "back") {
    return "оборот";
  }
  return "сторона не указана";
}

function shotFromModel(index: number, parsed: Record<string, unknown>): StructuredShot {
  const mrzRaw = text(parsed.mrz_raw);
  const cut = parseMrz(mrzRaw);
  const documentNumber = cut.found && cut.number.length >= 5 ? cut.number : modelNumber(parsed.document_number);
  const vin = text(parsed.vin).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const confidence = typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence) ? parsed.confidence : 0;
  const side = parsed.side === "front" || parsed.side === "back" ? parsed.side : "";
  return {
    index,
    documentClass: asClass(parsed.class),
    side,
    mrzRaw,
    documentNumber,
    surname: text(parsed.surname),
    givenNames: text(parsed.given_names),
    birthDate: isoDate(parsed.birth_date),
    sex: sexOf(parsed.sex),
    nationality: letters(parsed.nationality, 3),
    expiryDate: isoDate(parsed.expiry_date),
    issueDate: isoDate(parsed.issue_date),
    issuingAuthority: text(parsed.issuing_authority),
    pesel: text(parsed.pesel).replace(/\D/g, ""),
    blankSeries: text(parsed.blank_series),
    vin: vin.length === 17 ? vin : "",
    registrationNumber: text(parsed.registration_number).toUpperCase().replace(/[^A-Z0-9]/g, ""),
    companyName: text(parsed.company_name),
    nip: text(parsed.nip).replace(/\D/g, ""),
    krs: text(parsed.krs).replace(/\D/g, ""),
    confidence: Math.min(1, Math.max(0, confidence)),
  };
}

function screenedFile(shot: StructuredShot): ScreenedFile {
  const cut = parseMrz(shot.mrzRaw);
  const numberKey = cut.found && cut.number.length >= 5 ? cut.number : shot.documentNumber;
  const seriesKey = blankKey(shot.blankSeries);
  const file: ScreenedFile = {
    index: shot.index,
    documentClass: shot.documentClass,
    label: CLASS_LABEL[shot.documentClass],
    joinKey: "",
    blankKey: seriesKey,
    numberKey,
    blankRaw: shot.blankSeries,
    numberRaw: shot.documentNumber,
    mrzRaw: shot.mrzRaw,
    mrzCut: cut.found ? cut : null,
    readFailure: "",
  };
  file.joinKey = seriesKey || numberKey;
  return file;
}

function isRegistration(documentClass: DocumentClass): boolean {
  return documentClass === "registration" || documentClass === "registration_temporary";
}

function isIdentity(documentClass: DocumentClass): boolean {
  return (
    documentClass === "passport_by" ||
    documentClass === "passport_ua" ||
    documentClass === "passport_pl" ||
    documentClass === "id" ||
    documentClass === "residence" ||
    documentClass === "identity_card"
  );
}

function bothDiffer(left: string, right: string, same: (a: string, b: string) => boolean): boolean {
  return left.length > 0 && right.length > 0 && !same(left, right);
}

function fieldFailure(shots: StructuredShot[]): string {
  if (shots.length < 2) {
    return "";
  }
  const [first, second] = shots;
  if (isRegistration(first.documentClass)) {
    const left = blankKey(first.blankSeries);
    const right = blankKey(second.blankSeries);
    if (!left || !right) {
      return "ключ не извлечён";
    }
    if (left !== right) {
      return "бланки различаются";
    }
    if (first.vin && second.vin && first.vin !== second.vin) {
      return "VIN не совпал";
    }
    if (first.registrationNumber && second.registrationNumber && first.registrationNumber !== second.registrationNumber) {
      return "регистрационный номер не совпал";
    }
    return "";
  }
  if (!isIdentity(first.documentClass)) {
    if (bothDiffer(first.nip, second.nip, (a, b) => a === b)) {
      return "NIP не совпадает";
    }
    if (bothDiffer(first.companyName, second.companyName, (a, b) => a.toUpperCase() === b.toUpperCase())) {
      return "Название не совпадает";
    }
    return "";
  }
  if (!first.documentNumber || !second.documentNumber || !sameDocumentNumber(first.documentNumber, second.documentNumber)) {
    return "номера различаются";
  }
  if (!first.surname || !second.surname || !namesMatch(first.surname, second.surname)) {
    return "фамилии различаются";
  }
  if (first.givenNames && second.givenNames && !namesMatch(`${first.givenNames} ${first.surname}`, `${second.givenNames} ${second.surname}`)) {
    return "имена различаются";
  }
  if (bothDiffer(first.birthDate, second.birthDate, (a, b) => canonicalDate(a) === canonicalDate(b))) {
    return "дата рождения не совпала";
  }
  if (first.sex && second.sex && sexKey(first.sex) !== sexKey(second.sex)) {
    return "пол не совпал";
  }
  if (bothDiffer(first.nationality, second.nationality, (a, b) => a === b)) {
    return "гражданство не совпало";
  }
  if (bothDiffer(first.expiryDate, second.expiryDate, (a, b) => canonicalDate(a) === canonicalDate(b))) {
    return "срок действия не совпал";
  }
  return "";
}

function failureText(documentClass: DocumentClass, reason: string): string {
  if (isRegistration(documentClass) && reason !== "ключ не извлечён") {
    return `Данные в техпаспорте не соответствуют друг другу. Условие: ${reason}.`;
  }
  return `${DIFFERENT_SIDES}. Условие: ${reason}.`;
}

async function readSheet(
  photo: VisionPhoto,
  index: number,
  signal: AbortSignal | undefined,
  progress: ((text: string) => void) | undefined,
): Promise<StructuredShot | "timeout" | "error"> {
  const photoNo = index + 1;
  const started = Date.now();
  progress?.(`Фото ${photoNo} принято. Читаем JSON…`);
  try {
    const parsed = await completeVision({
      photo,
      prompt: SHEET_PROMPT,
      schema: SHEET_SCHEMA,
      name: "document_sheet",
      signal,
      detail: "high",
      timeoutMs: SHEET_TIMEOUT_MS,
    });
    const shot = shotFromModel(index, parsed);
    progress?.(
      `Фото ${photoNo}: класс ${CLASS_LABEL[shot.documentClass]}, сторона ${sideLabel(shot.side)}, номер ${shot.documentNumber || shot.blankSeries || "не извлечён"}, фамилия ${shot.surname || "нет"}. ${secondsSince(started)} с.`,
    );
    return shot;
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    const timedOut = error instanceof RegistrationError && error.message.includes("не ответила за");
    progress?.(
      timedOut
        ? `Фото ${photoNo}: не успели прочитать. ${secondsSince(started)} с.`
        : `Фото ${photoNo}: не удалось прочитать. ${secondsSince(started)} с.`,
    );
    return timedOut ? "timeout" : "error";
  }
}

/** One structured model read per photo. Class, number and side checks stay in code. */
export async function readStructuredDocument(
  photos: VisionPhoto[],
  allowed: readonly DocumentClass[],
  signal?: AbortSignal,
  progress?: (text: string) => void,
): Promise<StructuredReading> {
  if (photos.length < 1 || photos.length > 2) {
    throw new RegistrationError("Загрузите одну или две стороны документа", 400);
  }
  const started = Date.now();
  progress?.("Скан 2. Читаем каждое фото отдельным JSON.");
  const readings = await Promise.all(photos.map((photo, index) => readSheet(photo, index, signal, progress)));
  if (readings.some((item) => item === "timeout" || item === "error")) {
    progress?.(`Скан 2 завершён за ${secondsSince(started)} с. Результат: не все фото прочитаны.`);
    throw new RegistrationError("Не все фото удалось прочитать за отведённое время.", 422);
  }
  const shots = readings.filter((item): item is StructuredShot => typeof item !== "string");
  if (shots.some((shot) => shot.documentClass === "unknown" || !allowed.includes(shot.documentClass))) {
    progress?.(`Скан 2 завершён за ${secondsSince(started)} с. Результат: ${UNKNOWN_FORMAT}.`);
    throw new RegistrationError(UNKNOWN_FORMAT, 422);
  }
  progress?.("Сверка сторон. Сравниваем класс, номер и поля из JSON.");
  const files = shots.map(screenedFile);
  files.forEach((file, index) => progress?.(describeSide(file, index)));
  const match = files.length > 1 ? matchDocumentSides(files) : { ok: true, reason: "" as const };
  if (!match.ok) {
    const message = failureText(shots[0].documentClass, match.reason);
    progress?.(`Сверка завершена за ${secondsSince(started)} с. Результат: ${message}`);
    throw new RegistrationError(message, 422);
  }
  const fields = fieldFailure(shots);
  if (fields) {
    const message = failureText(shots[0].documentClass, fields);
    progress?.(`Сверка завершена за ${secondsSince(started)} с. Результат: ${message}`);
    throw new RegistrationError(message, 422);
  }
  const sideMessage = files.length > 1 ? SAME_SIDES : "";
  progress?.(`Сверка завершена за ${secondsSince(started)} с. Результат: ${sideMessage || "загружена одна сторона"}.`);
  return { documentClass: shots[0].documentClass, sideMessage, shots };
}
