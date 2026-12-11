import { matchLocalText, printedNumber, readLocalLines } from "./local-scan";
import {
  completeVision,
  parseMrz,
  RegistrationError,
  sameDocumentNumber,
  type MrzCut,
  type VisionPhoto,
} from "./registration-recognition";

export const DOCUMENT_CLASSES = [
  "passport_by",
  "passport_ua",
  "passport_pl",
  "id",
  "residence",
  "identity_card",
  "registration",
  "registration_temporary",
  "car_photo",
  "company",
  "unknown",
] as const;

export type DocumentClass = (typeof DOCUMENT_CLASSES)[number];

export const CLASS_LABEL: Record<DocumentClass, string> = {
  passport_by: "паспорт РБ",
  passport_ua: "паспорт УКР",
  passport_pl: "паспорт PL",
  id: "ID",
  residence: "czasowy pobyt",
  identity_card: "dowód osobisty",
  registration: "техпаспорт",
  registration_temporary: "техпаспорт временный",
  car_photo: "фотографии автомобиля",
  company: "документ компании",
  unknown: "не распознан",
};

export const UNKNOWN_FORMAT = "неопределенный формат";
export const DIFFERENT_SIDES = "Стороны от разных документов";
export const SAME_SIDES = "Стороны одного документа";

export const ADD_CAR_CLASSES: DocumentClass[] = ["registration", "registration_temporary", "car_photo"];
export const IDENTITY_CLASSES: DocumentClass[] = ["passport_by", "passport_ua", "passport_pl", "id", "residence", "identity_card"];
export const COMPANY_CLASSES: DocumentClass[] = ["company"];
export const CAR_PHOTO_CLASSES: DocumentClass[] = ["car_photo"];

const LIGHT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["class", "has_mrz"],
  properties: {
    class: {
      type: "string",
      enum: [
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
      ],
    },
    has_mrz: { type: "boolean" },
  },
} as const;

const LIGHT_PROMPT = `Определи тип документа на фото. Ответь строго в формате JSON:
{"class": "...", "has_mrz": true/false}

Допустимые значения class:
- czasowy_pobyt
- dowod_osobisty
- passport_rb
- passport_ukr
- passport_pl
- id_card
- tech_passport
- tech_passport_temp
- company_doc
- car_photo
- unknown

has_mrz = true только если внизу фото чётко видна машиночитаемая зона (строки из букв, цифр и символов <).

Никаких других полей и пояснений.`;

const LIGHT_TIMEOUT_MS = 0;

export type ScreenedFile = {
  index: number;
  documentClass: DocumentClass;
  label: string;
  joinKey: string;
  blankKey: string;
  numberKey: string;
  blankRaw: string;
  numberRaw: string;
  mrzRaw: string;
  mrzCut: MrzCut | null;
  /** Set when this photo's light call timed out or failed and the others were kept. */
  readFailure: "" | "timeout" | "error";
};

export type ScreenResult = {
  files: ScreenedFile[];
  sideMessage: string;
};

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

function asClass(value: unknown): DocumentClass {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (SHORT_CLASS[text]) {
    return SHORT_CLASS[text];
  }
  if (DOCUMENT_CLASSES.includes(text as DocumentClass)) {
    return text as DocumentClass;
  }
  if (text.includes("беларус") || text.includes("belarus") || text.includes("passport_by")) {
    return "passport_by";
  }
  if (text.includes("украин") || text.includes("ukrain") || text.includes("passport_ua")) {
    return "passport_ua";
  }
  if (text.includes("pobyt") || text.includes("czasow") || text.includes("residence")) {
    return "residence";
  }
  if (text.includes("osobist") || text.includes("identity_card")) {
    return "identity_card";
  }
  if (text.includes("pozwolen") || text.includes("registration_temporary")) {
    return "registration_temporary";
  }
  if (text.includes("rejestr") || text.includes("техпас") || text === "registration") {
    return "registration";
  }
  if (text.includes("samoch") || text.includes("авто") || text.includes("car_photo") || text === "car") {
    return "car_photo";
  }
  if (text.includes("krs") || text.includes("ceidg") || text.includes("compan")) {
    return "company";
  }
  if (text === "id" || text.includes("id-карт") || text.includes("id card")) {
    return "id";
  }
  return "unknown";
}

function blankJoin(value: string): string {
  const key = value.toUpperCase().replace(/SERIA/g, "").replace(/[^A-Z0-9]/g, "");
  return key.length >= 6 ? key : "";
}

function numberJoin(value: string): string {
  const key = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fromLine = key.match(/I[A-Z]?POL([A-Z0-9]{9})\d/);
  if (fromLine && key.length > fromLine[1].length + 1) {
    return fromLine[1];
  }
  if (/^[A-Z]{2}\d{8}$/.test(key) || /^[A-Z]{3}\d{7}$/.test(key)) {
    return key.slice(0, -1);
  }
  return key.length >= 5 ? key : "";
}

function joinKey(blankNumber: string, documentNumber: string): string {
  return blankJoin(blankNumber) || numberJoin(documentNumber);
}

export type SideMatchReason =
  | ""
  | "разные классы"
  | "ключ не извлечён"
  | "бланки различаются"
  | "номера различаются"
  | "контрольная цифра не сошлась";

function isRegistration(documentClass: DocumentClass): boolean {
  return documentClass === "registration" || documentClass === "registration_temporary";
}

function registrationKey(file: ScreenedFile): string {
  if (file.blankKey.length >= 6) {
    return file.blankKey;
  }
  if (file.numberKey.length >= 6 && file.numberKey.length !== 17) {
    return file.numberKey;
  }
  return "";
}

function sideKey(file: ScreenedFile): { key: string; checkFailed: boolean } {
  if (isRegistration(file.documentClass)) {
    return { key: registrationKey(file), checkFailed: false };
  }
  if (file.mrzCut?.found && file.mrzCut.number.length >= 5) {
    return { key: file.mrzCut.number, checkFailed: !file.mrzCut.checkOk };
  }
  return { key: file.numberKey || file.blankKey, checkFailed: false };
}

export function matchDocumentSides(files: ScreenedFile[]): { ok: boolean; reason: SideMatchReason } {
  const documents = files.filter((file) => file.documentClass !== "car_photo");
  if (documents.length < 2) {
    return { ok: true, reason: "" };
  }
  const [first] = documents;
  if (documents.some((file) => file.documentClass !== first.documentClass)) {
    return { ok: false, reason: "разные классы" };
  }
  if (isRegistration(first.documentClass)) {
    const keys = documents.map(registrationKey);
    if (keys.some((key) => key.length === 0)) {
      return { ok: false, reason: "ключ не извлечён" };
    }
    if (keys.some((key) => key !== keys[0])) {
      return { ok: false, reason: "бланки различаются" };
    }
    return { ok: true, reason: "" };
  }
  const keys = documents.map(sideKey);
  if (keys.some((item) => item.key.length < 5)) {
    return { ok: false, reason: "ключ не извлечён" };
  }
  if (!keys.every((item) => sameDocumentNumber(keys[0].key, item.key))) {
    return { ok: false, reason: "номера различаются" };
  }
  return { ok: true, reason: "" };
}

function clipped(value: string, limit = 40): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

export function describeSide(file: ScreenedFile, index: number): string {
  const key = sideKey(file);
  const parts = [`Сторона ${index + 1}: класс ${file.label}.`];
  const cut = file.mrzCut;
  if (cut?.found) {
    const format = cut.format === "td3" ? "TD3" : "TD1";
    parts.push(
      `MRZ: «${clipped(cut.raw, 90)}». Формат ${format}. Номер вырезан с позиции ${cut.position}, длина ${cut.length}. До отбрасывания контрольной цифры: ${cut.withCheck}. После: ${cut.number}. Контрольная цифра ${cut.checkOk ? "сошлась" : `не сошлась, ожидалась ${cut.expectedCheck}`}.`,
    );
  } else {
    parts.push("MRZ: нет.");
  }
  parts.push(`Ключ: ${key.key || "не извлечён"}.`);
  return parts.join(" ");
}

function secondsSince(started: number): number {
  return Math.round((Date.now() - started) / 1000);
}

function unreadFile(index: number, failure: "timeout" | "error"): ScreenedFile {
  return {
    index,
    documentClass: "unknown",
    label: CLASS_LABEL.unknown,
    joinKey: "",
    blankKey: "",
    numberKey: "",
    blankRaw: "",
    numberRaw: "",
    mrzRaw: "",
    mrzCut: null,
    readFailure: failure,
  };
}

function fileFromReading(
  index: number,
  documentClass: DocumentClass,
  blankRaw: string,
  numberRaw: string,
  mrzRaw: string,
  mrzCut: MrzCut | null,
): ScreenedFile {
  const blankKey = blankJoin(blankRaw);
  const numberKey = mrzCut?.found && mrzCut.number.length >= 5 ? mrzCut.number : numberJoin(numberRaw);
  const screened: ScreenedFile = {
    index,
    documentClass,
    label: CLASS_LABEL[documentClass],
    blankRaw,
    numberRaw,
    mrzRaw,
    mrzCut,
    blankKey,
    numberKey,
    joinKey: "",
    readFailure: "",
  };
  screened.joinKey = sideKey(screened).key || blankKey || numberKey;
  return screened;
}

async function readLight(
  photo: VisionPhoto,
  index: number,
  signal?: AbortSignal,
  progress?: (text: string) => void,
): Promise<ScreenedFile> {
  const photoNo = index + 1;
  const started = Date.now();
  progress?.(`Фото ${photoNo} принято. Определяем класс…`);
  const lines = await readLocalLines(photo.bytes);
  const local = matchLocalText(lines);
  const printed = printedNumber(lines);
  if (local?.key) {
    const screened = fileFromReading(
      index,
      local.documentClass,
      local.blankRaw,
      local.numberRaw || local.key,
      local.mrzRaw,
      local.mrzCut,
    );
    progress?.(`Фото ${photoNo}: класс ${screened.label}, ключ ${screened.joinKey || local.key}. ${secondsSince(started)} с.`);
    return screened;
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = await completeVision({
      photo,
      prompt: LIGHT_PROMPT,
      schema: LIGHT_SCHEMA,
      name: "document_class",
      signal,
      detail: "low",
      timeoutMs: LIGHT_TIMEOUT_MS,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    if (local) {
      const screened = fileFromReading(index, local.documentClass, local.blankRaw, printed, local.mrzRaw, local.mrzCut);
      progress?.(`Фото ${photoNo}: класс ${screened.label}, ключ ${screened.joinKey || "не извлечён"}. ${secondsSince(started)} с.`);
      return screened;
    }
    const timedOut = error instanceof RegistrationError && error.message.includes("не ответила за");
    progress?.(
      timedOut
        ? `Фото ${photoNo}: не успели определить класс. ${secondsSince(started)} с.`
        : `Фото ${photoNo}: не удалось определить класс. ${secondsSince(started)} с.`,
    );
    return unreadFile(index, timedOut ? "timeout" : "error");
  }
  const documentClass = asClass(parsed.class);
  const mrzCut = local?.mrzCut ?? null;
  const numberRaw = local?.numberRaw || printed;
  const screened = fileFromReading(index, documentClass, local?.blankRaw ?? "", numberRaw, local?.mrzRaw ?? "", mrzCut);
  progress?.(`Фото ${photoNo}: класс ${screened.label}, ключ ${screened.joinKey || "не извлечён"}. ${secondsSince(started)} с.`);
  return screened;
}

function readMrzCut(mrzRaw: string, numberRaw: string): MrzCut | null {
  const fromLine = parseMrz(mrzRaw);
  if (fromLine.found) {
    return fromLine;
  }
  const fromNumber = parseMrz(numberRaw);
  if (fromNumber.found) {
    return fromNumber;
  }
  return null;
}

export async function screenUploads(
  photos: VisionPhoto[],
  allowed: readonly DocumentClass[],
  signal?: AbortSignal,
  progress?: (text: string) => void,
): Promise<ScreenResult> {
  if (photos.length === 0) {
    throw new RegistrationError(UNKNOWN_FORMAT, 422);
  }
  const started = Date.now();
  progress?.("Шаг 1. Быстрая проверка началась. Определяем класс каждого фото.");
  let files: ScreenedFile[];
  try {
    files = await Promise.all(photos.map((photo, index) => readLight(photo, index, signal, progress)));
  } catch (error) {
    const message = error instanceof Error ? error.message : UNKNOWN_FORMAT;
    progress?.(`Шаг 1 завершён за ${secondsSince(started)} с. Результат: ${message}.`);
    throw error;
  }
  const missed = files.filter((file) => file.readFailure);
  if (missed.length > 0) {
    progress?.(
      `Шаг 1 завершён за ${secondsSince(started)} с. Результат: ${missed.map((file) => `фото ${file.index + 1} без класса`).join(", ")}.`,
    );
    throw new RegistrationError("Не все фото удалось прочитать за отведённое время. Повторите снимок, класс которого не определился.", 422);
  }
  if (files.some((file) => file.documentClass === "unknown" || !allowed.includes(file.documentClass))) {
    progress?.(`Шаг 1 завершён за ${secondsSince(started)} с. Результат: ${UNKNOWN_FORMAT}.`);
    throw new RegistrationError(UNKNOWN_FORMAT, 422);
  }
  progress?.(`Шаг 1 завершён за ${secondsSince(started)} с. Результат: ${files.map((file) => file.label).join(", ")}.`);
  progress?.("Шаг 2. Тип и стороны начался. Сверяем класс и ключ уже прочитанных фото.");
  const documents = files.filter((file) => file.documentClass !== "car_photo");
  documents.forEach((file, index) => progress?.(describeSide(file, index)));
  if (documents.length < 2) {
    progress?.(`Шаг 2 завершён за ${secondsSince(started)} с. Результат: загружена одна сторона.`);
    return { files, sideMessage: "" };
  }
  const match = matchDocumentSides(documents);
  if (!match.ok) {
    progress?.(`Шаг 2 завершён за ${secondsSince(started)} с. Результат: ${DIFFERENT_SIDES}. Условие: ${match.reason}.`);
    throw new RegistrationError(DIFFERENT_SIDES, 422);
  }
  progress?.(`Шаг 2 завершён за ${secondsSince(started)} с. Результат: ${SAME_SIDES}.`);
  return { files, sideMessage: SAME_SIDES };
}

export function uploadKindOf(documentClass: DocumentClass): "registration" | "car" | "identity" | "unknown" {
  if (documentClass === "registration" || documentClass === "registration_temporary") {
    return "registration";
  }
  if (documentClass === "car_photo") {
    return "car";
  }
  if (documentClass === "unknown" || documentClass === "company") {
    return "unknown";
  }
  return "identity";
}
