/**
 * Распознанные документы личности.
 * Пустые и нечитаемые поля остаются null — значения не додумываются.
 * Две фотографии одного документа склеиваются в один JSON.
 */

export type CardSide = "front" | "back";

export type DocumentType =
  | "karta_pobytu"
  | "karta_stalego_pobytu"
  | "karta_rezydenta_ue"
  | "passport_blr"
  | "passport_ukr"
  | "passport_pol"
  | "dowod_osobisty";

export type ScannedDocument = Record<string, unknown>;

type FieldBag = {
  documentType: DocumentType;
  documentTitle: string | null;
  permitType: string | null;
  country: string | null;
  documentNumber: string | null;
  surname: string | null;
  forenames: string | null;
  familyName: string | null;
  sex: string | null;
  nationality: string | null;
  dateOfBirth: string | null;
  dateOfExpiry: string | null;
  dateOfIssue: string | null;
  cardAccessNumber: string | null;
  remarks: string | null;
  issuingAuthority: string | null;
  placeOfBirth: string | null;
  countryOfBirth: string | null;
  addressOfRegistration: string | null;
  pesel: string | null;
  personalNumber: string | null;
  recordNumber: string | null;
  eyeColour: string | null;
  heightCm: number | null;
  parentsForenames: string[] | null;
  mrz: string[] | null;
  sides: CardSide[];
};

const RESIDENCE = new Set<DocumentType>([
  "karta_pobytu",
  "karta_stalego_pobytu",
  "karta_rezydenta_ue",
]);

const PERMIT_RU: Record<
  "karta_pobytu" | "karta_stalego_pobytu" | "karta_rezydenta_ue",
  string
> = {
  karta_pobytu: "временное разрешение на пребывание",
  karta_stalego_pobytu: "постоянное разрешение на пребывание",
  karta_rezydenta_ue: "карта резидента ЕС",
};

const ISSUING_COUNTRY: Record<DocumentType, string> = {
  karta_pobytu: "POL",
  karta_stalego_pobytu: "POL",
  karta_rezydenta_ue: "POL",
  passport_blr: "BLR",
  passport_ukr: "UKR",
  passport_pol: "POL",
  dowod_osobisty: "POL",
};

const TYPE_ALIASES: Record<string, DocumentType> = {
  karta_pobytu: "karta_pobytu",
  karta_pobytu_czasowego: "karta_pobytu",
  temporary_residence: "karta_pobytu",
  zezwolenie_na_pobyt_czasowy: "karta_pobytu",
  karta_stalego_pobytu: "karta_stalego_pobytu",
  permanent_residence: "karta_stalego_pobytu",
  pobyt_staly: "karta_stalego_pobytu",
  karta_rezydenta_ue: "karta_rezydenta_ue",
  rezydent_ue: "karta_rezydenta_ue",
  eu_resident: "karta_rezydenta_ue",
  eu_resident_card: "karta_rezydenta_ue",
  passport_blr: "passport_blr",
  belarus_passport: "passport_blr",
  passport_by: "passport_blr",
  passport_ukr: "passport_ukr",
  ukrainian_passport: "passport_ukr",
  passport_ua: "passport_ukr",
  passport_pol: "passport_pol",
  polish_passport: "passport_pol",
  passport_pl: "passport_pol",
  dowod_osobisty: "dowod_osobisty",
  polish_id: "dowod_osobisty",
};

const COUNTRY_CODES: Record<string, string> = {
  POL: "POL",
  POLSKA: "POL",
  POLAND: "POL",
  RP: "POL",
  BLR: "BLR",
  BELARUS: "BLR",
  BIALORUS: "BLR",
  BY: "BLR",
  UKR: "UKR",
  UKRAINE: "UKR",
  UKRAINA: "UKR",
  UA: "UKR",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function stripMarks(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function fold(value: string): string {
  return stripMarks(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function aliasKey(value: string): string {
  return stripMarks(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function field(source: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined) return source[key];
  }
  return undefined;
}

function permitHint(value: unknown): DocumentType | null {
  const text = cleanText(value);
  if (!text) return null;
  const folded = fold(text);
  if (
    folded.includes("REZYDENT") &&
    (folded.includes(" UE") || folded.endsWith(" UE") || folded.includes("EU"))
  ) {
    return "karta_rezydenta_ue";
  }
  if (folded.includes("STAL") || folded.includes("PERMANENT")) {
    return "karta_stalego_pobytu";
  }
  if (folded.includes("CZASOW") || folded.includes("TEMPORARY")) {
    return "karta_pobytu";
  }
  return null;
}

function aliasType(value: unknown): DocumentType | null {
  const text = cleanText(value);
  if (!text) return null;
  return TYPE_ALIASES[aliasKey(text)] ?? null;
}

function resolveType(documentType: unknown, permitType: unknown): DocumentType | null {
  const hinted = permitHint(permitType);
  const named = aliasType(documentType);
  if (hinted && (!named || RESIDENCE.has(named))) return hinted;
  return named;
}

function cleanCountry(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const folded = fold(text).replace(/ /g, "");
  return COUNTRY_CODES[folded] ?? text;
}

function cleanDocumentNumber(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const compact = text.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  if (compact.length < 5 || compact.length > 20) return null;
  return compact;
}

function cleanDigits(value: unknown, length: number): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  return digits.length === length ? digits : null;
}

function cleanSex(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const folded = fold(text);
  if (folded === "M" || folded === "MALE" || folded === "MEZCZYZNA") return "M";
  if (folded === "F" || folded === "K" || folded === "FEMALE" || folded === "KOBIETA") {
    return "F";
  }
  return text;
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmyMatch = /^(\d{2})[./-](\d{2})[./-](\d{4})$/.exec(trimmed);
  const iso = isoMatch
    ? trimmed
    : dmyMatch
      ? `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`
      : null;
  if (!iso) return null;
  const [yearText, monthText, dayText] = iso.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return iso;
}

function cleanHeight(value: unknown): number | null {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(/^(\d{2,3})/.exec(value.trim())?.[1])
        : Number.NaN;
  if (!Number.isInteger(numeric) || numeric < 50 || numeric > 250) return null;
  return numeric;
}

function cleanNameList(value: unknown): string[] | null {
  const parts: string[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = cleanText(item);
      if (text) parts.push(text);
    }
  } else if (typeof value === "string") {
    for (const item of value.split(/[,;/]| i | and /i)) {
      const text = cleanText(item);
      if (text) parts.push(text);
    }
  }
  return parts.length > 0 ? parts : null;
}

function cleanMrz(value: unknown): string[] | null {
  const source = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/\r?\n/)
      : [];
  const lines: string[] = [];
  for (const item of source) {
    if (typeof item !== "string") continue;
    const line = item.replace(/\s+/g, "").toUpperCase();
    if (line.length < 20 || !/^[A-Z0-9<]+$/.test(line)) continue;
    if (!lines.includes(line)) lines.push(line);
  }
  return lines.length > 0 ? lines : null;
}

function cleanShortText(value: unknown, max: number): string | null {
  const text = cleanText(value);
  if (!text || text.length > max) return null;
  return text;
}

function bagFromSource(
  documentType: DocumentType,
  source: Record<string, unknown>,
  sides: CardSide[],
): FieldBag {
  return {
    documentType,
    documentTitle: cleanText(field(source, "documentTitle", "document_title")),
    permitType: cleanText(field(source, "permitType", "permit_type")),
    country: cleanCountry(field(source, "country")),
    documentNumber: cleanDocumentNumber(
      field(source, "documentNumber", "document_number"),
    ),
    surname: cleanText(field(source, "surname", "lastName")),
    forenames: cleanText(field(source, "forenames", "givenNames", "given_names")),
    familyName: cleanText(field(source, "familyName", "family_name")),
    sex: cleanSex(field(source, "sex")),
    nationality: cleanCountry(field(source, "nationality")),
    dateOfBirth: normalizeDate(field(source, "dateOfBirth", "date_of_birth")),
    dateOfExpiry: normalizeDate(field(source, "dateOfExpiry", "date_of_expiry")),
    dateOfIssue: normalizeDate(field(source, "dateOfIssue", "date_of_issue")),
    cardAccessNumber: cleanDigits(
      field(source, "cardAccessNumber", "card_access_number"),
      6,
    ),
    remarks: cleanText(field(source, "remarks")),
    issuingAuthority: cleanText(field(source, "issuingAuthority", "issuing_authority")),
    placeOfBirth: cleanText(field(source, "placeOfBirth", "place_of_birth")),
    countryOfBirth: cleanText(field(source, "countryOfBirth", "country_of_birth")),
    addressOfRegistration: cleanText(
      field(source, "addressOfRegistration", "address_of_registration"),
    ),
    pesel: cleanDigits(field(source, "pesel"), 11),
    personalNumber: cleanShortText(
      field(source, "personalNumber", "personal_number"),
      32,
    ),
    recordNumber: cleanShortText(field(source, "recordNumber", "record_number"), 40),
    eyeColour: cleanText(field(source, "eyeColour", "eye_colour")),
    heightCm: cleanHeight(field(source, "heightCm", "height_cm")),
    parentsForenames: cleanNameList(
      field(source, "parentsForenames", "parents_forenames"),
    ),
    mrz: cleanMrz(field(source, "mrz")),
    sides: [...sides],
  };
}

function hasSignal(bag: FieldBag): boolean {
  return Boolean(
    bag.documentNumber ||
      bag.surname ||
      bag.forenames ||
      bag.mrz?.length ||
      bag.pesel ||
      bag.personalNumber ||
      bag.recordNumber,
  );
}

export function normalizeExtraction(payload: unknown, side: CardSide): FieldBag | null {
  if (!isRecord(payload)) return null;
  if (payload.accepted === false || payload.accepted === "false") return null;
  const nested = isRecord(payload.document) ? payload.document : null;
  const source = nested ?? payload;
  const documentType = resolveType(
    field(source, "documentType", "document_type"),
    field(source, "permitType", "permit_type"),
  );
  if (!documentType) return null;
  const bag = bagFromSource(documentType, source, [side]);
  return hasSignal(bag) ? bag : null;
}

function numbersMatch(left: string, right: string): boolean {
  if (left === right) return true;
  const shorter = left.length < right.length ? left : right;
  const longer = left.length < right.length ? right : left;
  return (
    shorter.length >= 8 &&
    longer.length === shorter.length + 1 &&
    longer.startsWith(shorter) &&
    /\d$/.test(longer)
  );
}

function mrzHaystack(bag: FieldBag): string {
  return (bag.mrz ?? []).join("");
}

function numberInMrz(number: string | null, bag: FieldBag): boolean {
  if (!number || number.length < 6) return false;
  return mrzHaystack(bag).includes(number);
}

function mrzOverlap(left: FieldBag, right: FieldBag): boolean {
  const lines = new Set(left.mrz ?? []);
  return (right.mrz ?? []).some((line) => lines.has(line));
}

function namesMatch(left: FieldBag, right: FieldBag): boolean {
  if (!left.surname || !right.surname || !left.forenames || !right.forenames) {
    return false;
  }
  return (
    fold(left.surname) === fold(right.surname) &&
    fold(left.forenames) === fold(right.forenames)
  );
}

function datesCompatible(left: FieldBag, right: FieldBag): boolean {
  const keys = ["dateOfBirth", "dateOfExpiry", "dateOfIssue"] as const;
  let shared = 0;
  for (const key of keys) {
    const a = left[key];
    const b = right[key];
    if (a && b) {
      if (a !== b) return false;
      shared += 1;
    }
  }
  return shared > 0;
}

export function sameDocument(left: FieldBag, right: FieldBag): boolean {
  if (left.documentNumber && right.documentNumber) {
    return numbersMatch(left.documentNumber, right.documentNumber);
  }
  if (
    numberInMrz(left.documentNumber, right) ||
    numberInMrz(right.documentNumber, left) ||
    mrzOverlap(left, right)
  ) {
    return true;
  }
  if (left.documentType !== right.documentType) return false;
  return namesMatch(left, right) && datesCompatible(left, right);
}

function prefer<T>(primary: T | null, secondary: T | null): T | null {
  return primary ?? secondary;
}

function unionStrings(primary: string[] | null, secondary: string[] | null): string[] | null {
  const out: string[] = [];
  for (const list of [primary, secondary]) {
    for (const item of list ?? []) {
      if (!out.includes(item)) out.push(item);
    }
  }
  return out.length > 0 ? out : null;
}

function unionSides(primary: readonly CardSide[], secondary: readonly CardSide[]): CardSide[] {
  const present = new Set<CardSide>([...primary, ...secondary]);
  const sides: CardSide[] = [];
  if (present.has("front")) sides.push("front");
  if (present.has("back")) sides.push("back");
  return sides;
}

function mergeBags(primary: FieldBag, secondary: FieldBag): FieldBag {
  return {
    documentType: primary.documentType,
    documentTitle: prefer(primary.documentTitle, secondary.documentTitle),
    permitType: prefer(primary.permitType, secondary.permitType),
    country: prefer(primary.country, secondary.country),
    documentNumber: prefer(primary.documentNumber, secondary.documentNumber),
    surname: prefer(primary.surname, secondary.surname),
    forenames: prefer(primary.forenames, secondary.forenames),
    familyName: prefer(primary.familyName, secondary.familyName),
    sex: prefer(primary.sex, secondary.sex),
    nationality: prefer(primary.nationality, secondary.nationality),
    dateOfBirth: prefer(primary.dateOfBirth, secondary.dateOfBirth),
    dateOfExpiry: prefer(primary.dateOfExpiry, secondary.dateOfExpiry),
    dateOfIssue: prefer(primary.dateOfIssue, secondary.dateOfIssue),
    cardAccessNumber: prefer(primary.cardAccessNumber, secondary.cardAccessNumber),
    remarks: prefer(primary.remarks, secondary.remarks),
    issuingAuthority: prefer(primary.issuingAuthority, secondary.issuingAuthority),
    placeOfBirth: prefer(primary.placeOfBirth, secondary.placeOfBirth),
    countryOfBirth: prefer(primary.countryOfBirth, secondary.countryOfBirth),
    addressOfRegistration: prefer(
      primary.addressOfRegistration,
      secondary.addressOfRegistration,
    ),
    pesel: prefer(primary.pesel, secondary.pesel),
    personalNumber: prefer(primary.personalNumber, secondary.personalNumber),
    recordNumber: prefer(primary.recordNumber, secondary.recordNumber),
    eyeColour: prefer(primary.eyeColour, secondary.eyeColour),
    heightCm: prefer(primary.heightCm, secondary.heightCm),
    parentsForenames: unionStrings(primary.parentsForenames, secondary.parentsForenames),
    mrz: unionStrings(primary.mrz, secondary.mrz),
    sides: unionSides(primary.sides, secondary.sides),
  };
}

function emptyBag(documentType: DocumentType): FieldBag {
  return bagFromSource(documentType, {}, []);
}

function pickType(group: readonly FieldBag[]): DocumentType {
  const titled = group.find((item) => item.documentTitle || item.permitType);
  if (titled) return titled.documentType;
  const front = group.find((item) => item.sides.includes("front"));
  return (front ?? group[0]).documentType;
}

function toPublic(bag: FieldBag): ScannedDocument {
  const country = bag.country ?? ISSUING_COUNTRY[bag.documentType];
  const sides = unionSides(bag.sides, []);
  if (
    bag.documentType === "karta_pobytu" ||
    bag.documentType === "karta_stalego_pobytu" ||
    bag.documentType === "karta_rezydenta_ue"
  ) {
    return {
      documentType: bag.documentType,
      documentTitle: bag.documentTitle,
      permitType: bag.permitType,
      permitTypeRu: PERMIT_RU[bag.documentType],
      country,
      documentNumber: bag.documentNumber,
      surname: bag.surname,
      forenames: bag.forenames,
      sex: bag.sex,
      nationality: bag.nationality,
      dateOfBirth: bag.dateOfBirth,
      dateOfExpiry: bag.dateOfExpiry,
      cardAccessNumber: bag.cardAccessNumber,
      remarks: bag.remarks,
      dateOfIssue: bag.dateOfIssue,
      issuingAuthority: bag.issuingAuthority,
      placeOfBirth: bag.placeOfBirth,
      countryOfBirth: bag.countryOfBirth,
      addressOfRegistration: bag.addressOfRegistration,
      pesel: bag.pesel,
      eyeColour: bag.eyeColour,
      heightCm: bag.heightCm,
      parentsForenames: bag.parentsForenames,
      mrz: bag.mrz,
      sides,
    };
  }
  if (bag.documentType === "dowod_osobisty") {
    return {
      documentType: bag.documentType,
      documentTitle: bag.documentTitle,
      country,
      documentNumber: bag.documentNumber,
      surname: bag.surname,
      forenames: bag.forenames,
      familyName: bag.familyName,
      sex: bag.sex,
      nationality: bag.nationality,
      dateOfBirth: bag.dateOfBirth,
      placeOfBirth: bag.placeOfBirth,
      pesel: bag.pesel,
      dateOfIssue: bag.dateOfIssue,
      dateOfExpiry: bag.dateOfExpiry,
      issuingAuthority: bag.issuingAuthority,
      parentsForenames: bag.parentsForenames,
      mrz: bag.mrz,
      sides,
    };
  }
  const passport = {
    documentType: bag.documentType,
    documentTitle: bag.documentTitle,
    country,
    documentNumber: bag.documentNumber,
    surname: bag.surname,
    forenames: bag.forenames,
    sex: bag.sex,
    nationality: bag.nationality,
    dateOfBirth: bag.dateOfBirth,
    placeOfBirth: bag.placeOfBirth,
    dateOfIssue: bag.dateOfIssue,
    dateOfExpiry: bag.dateOfExpiry,
    issuingAuthority: bag.issuingAuthority,
    personalNumber: bag.personalNumber,
    mrz: bag.mrz,
    sides,
  };
  if (bag.documentType === "passport_ukr") {
    return { ...passport, recordNumber: bag.recordNumber };
  }
  if (bag.documentType === "passport_pol") {
    return { ...passport, pesel: bag.pesel };
  }
  return passport;
}

export function mergeDocuments(items: readonly FieldBag[]): ScannedDocument[] {
  const groups: FieldBag[][] = [];
  for (const item of items) {
    const group = groups.find((existing) =>
      existing.some((member) => sameDocument(member, item)),
    );
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    const documentType = pickType(group);
    const ordered = [...group].sort((left, right) => {
      const rank = (bag: FieldBag) => (bag.sides.includes("front") ? 0 : 1);
      return rank(left) - rank(right);
    });
    let acc = emptyBag(documentType);
    for (const item of ordered) acc = mergeBags(acc, item);
    acc = { ...acc, documentType, sides: unionSides(acc.sides, []) };
    return toPublic(acc);
  });
}

export function sniffImageMime(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}
