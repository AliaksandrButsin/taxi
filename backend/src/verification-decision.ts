import { identityMrzNumber, namesMatch, parseMrz, residenceMrzNumber, sameDocumentNumber } from "./registration-recognition";

export type FactSourceName =
  | "PASSPORT"
  | "ID_CARD"
  | "COMPANY_DOCUMENT"
  | "MANUAL"
  | "REGISTRATION"
  | "RESIDENCE_PERMIT"
  | "IDENTITY_CARD";

export type VerificationOutcome = "VERIFIED" | "PENDING" | "REJECTED";

export type DecidedFact = {
  field: string;
  label: string;
  value: string;
  source: FactSourceName;
};

export type VerificationDecision = {
  status: VerificationOutcome;
  comment: string;
  facts: DecidedFact[];
};

const INDIVIDUAL_FIELDS = [
  ["givenNames", "Имя"],
  ["surname", "Фамилия"],
  ["birthDate", "Дата рождения"],
  ["documentNumber", "Номер документа"],
  ["expiresAt", "Срок действия"],
  ["pesel", "PESEL"],
] as const;

const COMPANY_FIELDS = [
  ["companyName", "Название"],
  ["nip", "NIP"],
  ["representativeName", "Представитель"],
  ["representativeRole", "Основание"],
  ["documentNumber", "Номер документа"],
] as const;

export function canonicalDate(value: string): string {
  const dotted = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (dotted) {
    return `${dotted[1]}.${dotted[2]}.${dotted[3]}`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (iso) {
    return `${iso[3]}.${iso[2]}.${iso[1]}`;
  }
  return "";
}

export function digits(value: string): string {
  return value.replace(/\D/g, "");
}

function clean(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/gi, "l")
    .toLocaleLowerCase("pl")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function orgMatch(left: string, right: string): boolean {
  const a = fold(left);
  const b = fold(right);
  if (a.length < 3 || b.length < 3) {
    return false;
  }
  return a === b || a.includes(b) || b.includes(a);
}

function sourceFor(
  field: string,
  extracted: Record<string, string>,
  submitted: string,
  recognized: FactSourceName,
): FactSourceName {
  const original = clean(extracted[field]);
  if (submitted !== original && submitted.length > 0) {
    return "MANUAL";
  }
  return recognized;
}

function rows(
  catalog: readonly (readonly [string, string])[],
  extracted: Record<string, string>,
  submitted: Record<string, string>,
  recognized: FactSourceName,
): DecidedFact[] {
  return catalog.map(([field, label]) => {
    const value = field === "birthDate" || field === "expiresAt"
      ? canonicalDate(submitted[field] ?? "") || clean(submitted[field])
      : field === "nip" || field === "pesel"
        ? digits(submitted[field] ?? "")
        : clean(submitted[field]);
    return { field, label, value, source: sourceFor(field, extracted, value, recognized) };
  });
}

export function decideIndividual(input: {
  documentKind: "passport" | "id" | "other" | "unknown";
  sideError: "" | "missing" | "mismatch" | "name" | "surname" | "given" | "check_digit" | "birth" | "expiry";
  extracted: Record<string, string>;
  submitted: Record<string, string>;
  accountPesel: string;
  accountBirthDate: string;
}): VerificationDecision {
  const recognized: FactSourceName = input.documentKind === "id" ? "ID_CARD" : "PASSPORT";
  const facts = rows(INDIVIDUAL_FIELDS, input.extracted, input.submitted, recognized);
  const submittedName = `${clean(input.submitted.givenNames)} ${clean(input.submitted.surname)}`.trim();
  const extractedName = `${clean(input.extracted.givenNames)} ${clean(input.extracted.surname)}`.trim();
  const reject = (comment: string): VerificationDecision => ({ status: "REJECTED", comment, facts });

  if (input.sideError === "check_digit") {
    return reject("контрольная цифра не сошлась");
  }
  if (input.sideError === "birth") {
    return reject("дата рождения не совпала");
  }
  if (input.sideError === "expiry") {
    return reject("срок действия не совпал");
  }
  if (input.sideError === "mismatch") {
    return reject("Фото паспорта/ID не относятся к одному документу");
  }
  if (input.sideError === "missing") {
    return reject("Не удалось прочитать номер паспорта/ID на одной из сторон. Переснимите фото.");
  }
  if (input.documentKind !== "passport" && input.documentKind !== "id") {
    return reject("Не тот тип документа");
  }
  if (submittedName.length === 0 || clean(input.submitted.documentNumber).length === 0) {
    return reject("Документ нечитаем");
  }
  if (input.sideError === "surname") {
    return reject("фамилии различаются");
  }
  if (input.sideError === "given" || input.sideError === "name") {
    return reject("имена различаются");
  }
  if (extractedName.length > 0 && !namesMatch(extractedName, submittedName)) {
    return { status: "PENDING", comment: "", facts };
  }

  const accountBirth = canonicalDate(input.accountBirthDate);
  const submittedBirth = canonicalDate(input.submitted.birthDate ?? "");
  if (accountBirth && submittedBirth && accountBirth !== submittedBirth) {
    return reject("Дата рождения не совпадает с данными регистрации");
  }
  const accountPesel = digits(input.accountPesel);
  const submittedPesel = digits(input.submitted.pesel ?? "");
  if (accountPesel && submittedPesel && accountPesel !== submittedPesel) {
    return reject("PESEL не совпадает с данными регистрации");
  }
  if (!accountBirth || !submittedBirth || clean(input.submitted.documentNumber).length === 0) {
    return { status: "PENDING", comment: "", facts };
  }
  return { status: "VERIFIED", comment: "", facts };
}

export function decideCompany(input: {
  documentKind: "krs" | "ceidg" | "other" | "unknown";
  extracted: Record<string, string>;
  submitted: Record<string, string>;
  accountNip: string;
  accountName: string;
}): VerificationDecision {
  const facts = rows(COMPANY_FIELDS, input.extracted, input.submitted, "COMPANY_DOCUMENT");
  const reject = (comment: string): VerificationDecision => ({ status: "REJECTED", comment, facts });
  if (input.documentKind !== "krs" && input.documentKind !== "ceidg") {
    return reject("Не тот тип документа");
  }
  const companyName = clean(input.submitted.companyName);
  const nip = digits(input.submitted.nip ?? "");
  if (companyName.length === 0 && nip.length === 0) {
    return reject("Документ нечитаем");
  }
  const extractedName = clean(input.extracted.companyName);
  if (extractedName.length > 0 && companyName.length > 0 && !orgMatch(extractedName, companyName)) {
    return { status: "PENDING", comment: "", facts };
  }
  const accountNip = digits(input.accountNip);
  if (accountNip && nip && accountNip !== nip) {
    return reject("NIP не совпадает");
  }
  const accountName = clean(input.accountName);
  if (accountName && companyName && !orgMatch(accountName, companyName)) {
    return reject("Название не совпадает");
  }
  if (!nip || !companyName || clean(input.submitted.representativeName).length === 0 || !accountNip) {
    return { status: "PENDING", comment: "", facts };
  }
  return { status: "VERIFIED", comment: "", facts };
}

const RESIDENCE_FIELDS = [
  ["documentTitle", "Заголовок документа"],
  ["cardNumber", "Серия и номер карты"],
  ["surname", "Фамилия"],
  ["givenNames", "Имя (имена)"],
  ["birthDate", "Дата рождения"],
  ["sex", "Пол"],
  ["nationality", "Гражданство"],
  ["validUntil", "Действительна до"],
  ["issueDate", "Дата выдачи"],
  ["issuingAuthority", "Орган выдачи"],
  ["permitType", "Вид разрешения"],
  ["remarks", "Примечания"],
  ["holderSignature", "Подпись владельца"],
  ["pesel", "Номер PESEL"],
  ["fatherName", "Имя отца"],
  ["motherName", "Имя матери"],
  ["birthPlace", "Место рождения"],
  ["address", "Адрес прописки"],
  ["mrz", "Машиносчитываемая зона"],
] as const;

export const RESIDENCE_UNREADABLE = "Данные не читаются. Сделайте фотографию более чёткой.";
export const RESIDENCE_MISMATCH = "Загружены стороны разных документов. Проверьте фото.";

function cardKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function sexKey(value: string): "f" | "m" | "" {
  const token = value.trim().toUpperCase();
  if (token === "K" || token === "F" || token.startsWith("KOB")) {
    return "f";
  }
  if (token === "M" || token.startsWith("MEZ")) {
    return "m";
  }
  return "";
}

function sameToken(left: string, right: string): boolean {
  const a = cardKey(left);
  const b = cardKey(right);
  return a.length > 0 && a === b;
}

export type ResidenceCheck =
  | { ok: true }
  | { ok: false; reason: "unreadable" | "mismatch" | "wrong_type"; detail?: string };

/** Confirms both sides of a Karta pobytu belong to one card and match the printed template. */
export function identityFieldLog(kind: string, fields: Record<string, string>, failure = ""): string[] {
  const cut = parseMrz(fields.mrz || "");
  const faceKey = (fields.cardNumber || fields.documentNumber || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const lines = [
    `Сторона 1: класс ${kind}. MRZ: нет. Ключ: ${faceKey || "не извлечён"}. Фамилия: ${clean(fields.surname) || "нет"}. Имя: ${clean(fields.givenNames) || "нет"}.`,
  ];
  if (cut.found) {
    lines.push(
      `Сторона 2: класс ${kind}. MRZ: «${cut.raw}». Номер вырезан с позиции ${cut.position}, длина ${cut.length}. До отбрасывания контрольной цифры: ${cut.withCheck}. После: ${cut.number}. Контрольная цифра ${cut.checkOk ? "сошлась" : `не сошлась, ожидалась ${cut.expectedCheck}`}. Ключ: ${cut.number}. Фамилия: ${clean(fields.mrzSurname) || "нет"}. Имя: ${clean(fields.mrzGivenNames) || "нет"}.`,
    );
  } else {
    lines.push(`Сторона 2: класс ${kind}. MRZ: нет. Ключ: ${clean(fields.mrzDocumentNumber) || "не извлечён"}.`);
  }
  lines.push(failure ? `Второй проход. Условие: ${failure}.` : "Второй проход. Условие: совпало.");
  return lines;
}

export function checkResidenceCard(fields: Record<string, string>): ResidenceCheck {
  const title = fold(fields.documentTitle ?? "");
  if (title.length === 0) {
    return { ok: false, reason: "unreadable" };
  }
  if (!title.includes("pobyt") && !title.includes("residence")) {
    return { ok: false, reason: "wrong_type" };
  }
  const required = [
    "cardNumber",
    "surname",
    "givenNames",
    "birthDate",
    "sex",
    "nationality",
    "validUntil",
    "issueDate",
    "issuingAuthority",
    "permitType",
    "fatherName",
    "motherName",
    "birthPlace",
    "mrz",
    "mrzDocumentNumber",
  ];
  if (required.some((field) => clean(fields[field]).length === 0)) {
    return { ok: false, reason: "unreadable" };
  }
  if (
    canonicalDate(fields.birthDate) === "" ||
    canonicalDate(fields.validUntil) === "" ||
    canonicalDate(fields.issueDate) === ""
  ) {
    return { ok: false, reason: "unreadable" };
  }
  if (sexKey(fields.sex) === "" || cardKey(fields.nationality).length !== 3) {
    return { ok: false, reason: "unreadable" };
  }
  const pesel = clean(fields.pesel);
  if (pesel !== "—" && digits(pesel).length !== 11) {
    return { ok: false, reason: "unreadable" };
  }
  const residenceCut = parseMrz(fields.mrz ?? "");
  const residenceNumber = residenceCut.found ? residenceCut.number : residenceMrzNumber(fields.mrzDocumentNumber);
  if (!sameDocumentNumber(fields.cardNumber, residenceNumber)) {
    return { ok: false, reason: "mismatch", detail: "номера различаются" };
  }
  const frontName = `${clean(fields.givenNames)} ${clean(fields.surname)}`;
  const backName = `${clean(fields.mrzGivenNames)} ${clean(fields.mrzSurname)}`;
  if (clean(fields.mrzSurname).length === 0 || !namesMatch(clean(fields.surname), clean(fields.mrzSurname))) {
    return { ok: false, reason: "mismatch", detail: "фамилии различаются" };
  }
  if (clean(fields.mrzGivenNames).length > 0 && clean(fields.givenNames).length > 0 && !namesMatch(frontName, backName)) {
    return { ok: false, reason: "mismatch", detail: "имена различаются" };
  }
  if (clean(fields.mrzBirthDate).length > 0 && canonicalDate(fields.mrzBirthDate) !== canonicalDate(fields.birthDate)) {
    return { ok: false, reason: "mismatch", detail: "дата рождения не совпала" };
  }
  if (clean(fields.mrzSex).length > 0 && sexKey(fields.mrzSex) !== sexKey(fields.sex)) {
    return { ok: false, reason: "mismatch", detail: "пол не совпал" };
  }
  if (clean(fields.mrzNationality).length > 0 && !sameToken(fields.mrzNationality, fields.nationality)) {
    return { ok: false, reason: "mismatch", detail: "гражданство не совпало" };
  }
  if (clean(fields.mrzValidUntil).length > 0 && canonicalDate(fields.mrzValidUntil) !== canonicalDate(fields.validUntil)) {
    return { ok: false, reason: "mismatch", detail: "срок действия не совпал" };
  }
  return { ok: true };
}

export function residenceFacts(values: Record<string, string>, extracted: Record<string, string> = values): DecidedFact[] {
  return RESIDENCE_FIELDS.map(([field, label]) => {
    const raw = clean(values[field]);
    const value =
      field === "birthDate" || field === "validUntil" || field === "issueDate"
        ? canonicalDate(raw) || raw
        : field === "sex"
          ? sexKey(raw) === "f"
            ? "K"
            : sexKey(raw) === "m"
              ? "M"
              : raw
          : field === "nationality"
            ? cardKey(raw)
            : field === "pesel"
              ? raw === "—"
                ? "—"
                : digits(raw) || raw
              : raw || "—";
    const original = clean(extracted[field]);
    const source: FactSourceName = value !== original && original.length > 0 ? "MANUAL" : "RESIDENCE_PERMIT";
    return { field, label, value, source };
  });
}

const IDENTITY_CARD_FIELDS = [
  ["surname", "Фамилия"],
  ["givenNames", "Имя (имена)"],
  ["nationality", "Гражданство"],
  ["birthDate", "Дата рождения"],
  ["sex", "Пол"],
  ["documentNumber", "Серия и номер документа"],
  ["expiryDate", "Срок действия"],
  ["holderSignature", "Подпись"],
  ["can", "Номер CAN"],
  ["photo", "Фотография"],
  ["pesel", "Номер PESEL"],
  ["birthPlace", "Место рождения"],
  ["birthSurname", "Фамилия при рождении"],
  ["parentsNames", "Имена родителей"],
  ["issuingAuthority", "Орган выдачи"],
  ["identityCardNumber", "Номер удостоверения"],
  ["issueDate", "Дата выдачи"],
  ["mrz", "Машиносчитываемая зона"],
] as const;

/** Confirms both sides of a Polish identity card belong to one document. */
export function checkIdentityCard(fields: Record<string, string>): ResidenceCheck {
  if (clean(fields.documentKind) !== "identity_card") {
    return { ok: false, reason: "wrong_type" };
  }
  const required = [
    "surname",
    "givenNames",
    "nationality",
    "birthDate",
    "sex",
    "documentNumber",
    "expiryDate",
    "can",
    "pesel",
    "birthPlace",
    "parentsNames",
    "issuingAuthority",
    "identityCardNumber",
    "issueDate",
    "mrz",
    "mrzDocumentNumber",
  ];
  if (required.some((field) => clean(fields[field]).length === 0)) {
    return { ok: false, reason: "unreadable" };
  }
  if (canonicalDate(fields.birthDate) === "" || canonicalDate(fields.expiryDate) === "" || canonicalDate(fields.issueDate) === "") {
    return { ok: false, reason: "unreadable" };
  }
  if (sexKey(fields.sex) === "" || digits(fields.can).length !== 6 || digits(fields.pesel).length !== 11) {
    return { ok: false, reason: "unreadable" };
  }
  const number = cardKey(fields.documentNumber);
  if (!/^[A-Z]{3}\d{6}$/.test(number)) {
    return { ok: false, reason: "unreadable" };
  }
  if (!clean(fields.photo).includes("основное")) {
    return { ok: false, reason: "unreadable" };
  }
  const cardCut = parseMrz(fields.mrz ?? "");
  const mrzNumber = cardCut.found ? cardCut.number : identityMrzNumber(fields.mrzDocumentNumber);
  const sameNumber = (left: string, right: string) => sameDocumentNumber(left, right) || (cardKey(left).length > 0 && cardKey(left) === cardKey(right));
  if (!sameNumber(fields.documentNumber, mrzNumber) || !sameNumber(fields.documentNumber, identityMrzNumber(fields.identityCardNumber))) {
    return { ok: false, reason: "mismatch", detail: "номера различаются" };
  }
  const frontName = `${clean(fields.givenNames)} ${clean(fields.surname)}`;
  const backName = `${clean(fields.mrzGivenNames)} ${clean(fields.mrzSurname)}`;
  if (clean(fields.mrzSurname).length === 0 || !namesMatch(clean(fields.surname), clean(fields.mrzSurname))) {
    return { ok: false, reason: "mismatch", detail: "фамилии различаются" };
  }
  if (clean(fields.mrzGivenNames).length > 0 && clean(fields.givenNames).length > 0 && !namesMatch(frontName, backName)) {
    return { ok: false, reason: "mismatch", detail: "имена различаются" };
  }
  if (clean(fields.mrzBirthDate).length > 0 && canonicalDate(fields.mrzBirthDate) !== canonicalDate(fields.birthDate)) {
    return { ok: false, reason: "mismatch", detail: "дата рождения не совпала" };
  }
  if (clean(fields.mrzSex).length > 0 && sexKey(fields.mrzSex) !== sexKey(fields.sex)) {
    return { ok: false, reason: "mismatch", detail: "пол не совпал" };
  }
  if (clean(fields.mrzExpiryDate).length > 0 && canonicalDate(fields.mrzExpiryDate) !== canonicalDate(fields.expiryDate)) {
    return { ok: false, reason: "mismatch", detail: "срок действия не совпал" };
  }
  return { ok: true };
}

export function identityCardFacts(values: Record<string, string>, extracted: Record<string, string> = values): DecidedFact[] {
  return IDENTITY_CARD_FIELDS.map(([field, label]) => {
    const raw = clean(values[field]);
    const value =
      field === "birthDate" || field === "expiryDate" || field === "issueDate"
        ? canonicalDate(raw) || raw
        : field === "sex"
          ? sexKey(raw) === "f"
            ? "K"
            : sexKey(raw) === "m"
              ? "M"
              : raw
          : field === "documentNumber" || field === "identityCardNumber"
            ? cardKey(raw)
            : field === "can" || field === "pesel"
              ? digits(raw)
              : raw || "—";
    const original = clean(extracted[field]);
    const source: FactSourceName = value !== original && original.length > 0 ? "MANUAL" : "IDENTITY_CARD";
    return { field, label, value, source };
  });
}
