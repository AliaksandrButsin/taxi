import { mkdir, writeFile } from "fs/promises";
import path from "path";
import type { IncomingMessage } from "http";
import Busboy from "busboy";
import type { DocumentType, FactSource, FactStatus, VerificationStatus } from "@prisma/client";
import { photoMediaType, prisma, type AuthOwner } from "./cars-http";
import { namesMatch, type VisionPhoto } from "./registration-recognition";
import {
  CLASS_LABEL,
  COMPANY_CLASSES,
  IDENTITY_CLASSES,
  type DocumentClass,
} from "./document-agent";
import { readStructuredDocument, type StructuredShot } from "./structured-scan";
import {
  canonicalDate,
  decideCompany,
  decideIndividual,
  identityCardFacts,
  orgMatch,
  residenceFacts,
  type DecidedFact,
  type FactSourceName,
  type VerificationOutcome,
} from "./verification-decision";

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const IDENTITY_TYPES: DocumentType[] = ["PASSPORT", "ID_CARD", "COMPANY_PROOF", "RESIDENCE_PERMIT"];

export class VerificationError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type VerificationFactView = {
  field: string;
  label: string;
  value: string;
  source: FactSourceName;
  status: "DRAFT" | "PENDING" | "CONFIRMED" | "REJECTED";
  comment: string;
};

export type VerificationView = {
  profileId: string;
  profileType: "INDIVIDUAL" | "LEGAL_ENTITY";
  status: VerificationStatus;
  comment: string;
  documentClass: string;
  classLabel: string;
  sideMessage: string;
  facts: VerificationFactView[];
};

function uploadsRoot(): string {
  return path.join(__dirname, "..", "uploads");
}

async function accessibleProfile(userId: string, profileId: string) {
  if (!profileId) {
    throw new VerificationError("Выберите профиль", 400);
  }
  const profile = await prisma.profile.findFirst({
    where: {
      id: profileId,
      OR: [{ ownerUserId: userId }, { members: { some: { userId } } }],
    },
  });
  if (!profile) {
    throw new VerificationError("Профиль не найден", 404);
  }
  return profile;
}

function kindLabel(kind: string): string {
  if (kind === "passport") {
    return "Паспорт";
  }
  if (kind === "id") {
    return "ID-карта";
  }
  if (kind === "krs") {
    return "KRS";
  }
  if (kind === "ceidg") {
    return "CEIDG";
  }
  if (kind === "residence") {
    return "Временное разрешение";
  }
  if (kind === "identity_card") {
    return "удостоверение личности или ID";
  }
  return "Другой";
}

function factStatus(outcome: VerificationOutcome | "DRAFT"): FactStatus {
  if (outcome === "VERIFIED") {
    return "CONFIRMED";
  }
  if (outcome === "REJECTED") {
    return "REJECTED";
  }
  if (outcome === "PENDING") {
    return "PENDING";
  }
  return "DRAFT";
}

function documentStatus(outcome: VerificationOutcome | "DRAFT"): "PENDING" | "APPROVED" | "REJECTED" {
  if (outcome === "VERIFIED") {
    return "APPROVED";
  }
  if (outcome === "REJECTED") {
    return "REJECTED";
  }
  return "PENDING";
}

function profileStatus(outcome: VerificationOutcome | "DRAFT"): VerificationStatus {
  if (outcome === "DRAFT") {
    return "UNVERIFIED";
  }
  return outcome;
}

async function savePacket(
  profile: { id: string; type: "INDIVIDUAL" | "LEGAL_ENTITY"; ownerUserId: string },
  outcome: VerificationOutcome | "DRAFT",
  comment: string,
  facts: DecidedFact[],
  meta: { documentKind: string; sideError: string },
  photos: Array<{ bytes: Buffer; fileUrl: string }>,
): Promise<VerificationView> {
  const status = factStatus(outcome);
  const docType: DocumentType =
    meta.documentKind === "residence"
      ? "RESIDENCE_PERMIT"
      : meta.documentKind === "identity_card"
        ? "ID_CARD"
        : profile.type === "LEGAL_ENTITY"
          ? "COMPANY_PROOF"
          : meta.documentKind === "id"
            ? "ID_CARD"
            : "PASSPORT";
  const source: FactSourceName =
    meta.documentKind === "residence"
      ? "RESIDENCE_PERMIT"
      : meta.documentKind === "identity_card"
        ? "IDENTITY_CARD"
        : profile.type === "LEGAL_ENTITY"
        ? "COMPANY_DOCUMENT"
        : meta.documentKind === "id"
          ? "ID_CARD"
          : "PASSPORT";
  const stored: DecidedFact[] = [
    ...facts,
    { field: "documentKind", label: "Тип документа", value: kindLabel(meta.documentKind), source },
    { field: "_documentKind", label: "Тип", value: meta.documentKind, source },
    { field: "_sideError", label: "Стороны", value: meta.sideError, source },
  ];
  await prisma.$transaction(async (tx) => {
    await tx.profileFact.deleteMany({ where: { profileId: profile.id } });
    await tx.document.deleteMany({ where: { profileId: profile.id, docType: { in: IDENTITY_TYPES } } });
    if (stored.length > 0) {
      await tx.profileFact.createMany({
        data: stored.map((fact) => ({
          profileId: profile.id,
          field: fact.field,
          label: fact.label,
          value: fact.value,
          source: fact.source as FactSource,
          status,
          comment: outcome === "REJECTED" ? comment : "",
        })),
      });
    }
    if (photos.length > 0) {
      await tx.document.createMany({
        data: photos.map((photo) => ({
          profileId: profile.id,
          docType,
          fileUrl: photo.fileUrl,
          status: documentStatus(outcome),
          rejectionReason: outcome === "REJECTED" ? comment : null,
        })),
      });
    }
    await tx.profile.update({
      where: { id: profile.id },
      data: {
        verificationStatus: profileStatus(outcome),
        verificationComment: comment || null,
      },
    });
  });
  if (profile.type === "INDIVIDUAL" && (outcome === "PENDING" || outcome === "VERIFIED")) {
    const given = stored.find((fact) => fact.field === "givenNames")?.value ?? "";
    const surname = stored.find((fact) => fact.field === "surname")?.value ?? "";
    const data: { fullName?: string; sex?: string; birthDate?: string; pesel?: string } = {};
    if (given && surname) {
      data.fullName = `${given} ${surname}`;
    }
    if (meta.documentKind === "residence" || meta.documentKind === "identity_card") {
      const sex = stored.find((fact) => fact.field === "sex")?.value;
      if (sex === "K") {
        data.sex = "женский";
      }
      if (sex === "M") {
        data.sex = "мужской";
      }
      const birth = stored.find((fact) => fact.field === "birthDate")?.value ?? "";
      if (birth && birth !== "—") {
        data.birthDate = birth;
      }
      const cardPesel = stored.find((fact) => fact.field === "pesel")?.value ?? "";
      const account = await prisma.user.findUnique({ where: { id: profile.ownerUserId }, select: { pesel: true } });
      if (cardPesel !== "—" && cardPesel.length === 11 && (!account?.pesel || account.pesel === cardPesel)) {
        data.pesel = cardPesel;
      }
    }
    if (Object.keys(data).length > 0) {
      await prisma.user.update({ where: { id: profile.ownerUserId }, data });
    }
  }
  return readView(profile.id);
}

async function readView(profileId: string): Promise<VerificationView> {
  const profile = await prisma.profile.findUnique({ where: { id: profileId } });
  if (!profile) {
    throw new VerificationError("Профиль не найден", 404);
  }
  const facts = await prisma.profileFact.findMany({
    where: { profileId },
    orderBy: { field: "asc" },
  });
  return {
    profileId: profile.id,
    profileType: profile.type,
    status: profile.verificationStatus,
    comment: profile.verificationComment ?? "",
    documentClass: "",
    classLabel: "",
    sideMessage: "",
    facts: facts
      .filter((fact) => !fact.field.startsWith("_"))
      .map((fact) => ({
        field: fact.field,
        label: fact.label,
        value: fact.value,
        source: fact.source,
        status: fact.status,
        comment: fact.comment ?? "",
      })),
  };
}

async function storePhotos(profileId: string, photos: VisionPhoto[]): Promise<Array<{ bytes: Buffer; fileUrl: string }>> {
  const dir = path.join(uploadsRoot(), "verification", profileId);
  await mkdir(dir, { recursive: true });
  const stored: Array<{ bytes: Buffer; fileUrl: string }> = [];
  for (let index = 0; index < photos.length; index += 1) {
    const photo = photos[index];
    const extension = photo.mediaType === "image/png" ? "png" : photo.mediaType === "image/webp" ? "webp" : "jpg";
    const filename = `${index + 1}.${extension}`;
    await writeFile(path.join(dir, filename), photo.bytes);
    stored.push({ bytes: photo.bytes, fileUrl: `uploads/verification/${profileId}/${filename}` });
  }
  return stored;
}

function asPhotos(files: Buffer[]): VisionPhoto[] {
  return files.map((bytes) => {
    const mediaType = photoMediaType(bytes);
    if (!mediaType) {
      throw new VerificationError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    return { bytes, mediaType };
  });
}

export function readVerificationUpload(req: IncomingMessage): Promise<{
  profileId: string;
  source: string;
  files: Buffer[];
  front: Buffer | null;
  back: Buffer | null;
  documentClass: string;
  confirmed: boolean;
  fields: Record<string, string>;
  extracted: Record<string, string>;
}> {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return Promise.reject(new VerificationError("Ожидается фото", 415));
  }
  return new Promise((resolve, reject) => {
    const parser = Busboy({
      headers: req.headers,
      limits: { files: 2, fileSize: MAX_PHOTO_BYTES, fields: 8, fieldSize: 20_000 },
    });
    const files: Buffer[][] = [];
    let front: Buffer[] | null = null;
    let back: Buffer[] | null = null;
    let profileId = "";
    let source = "";
    let documentClass = "";
    let confirmed = false;
    let fields: Record<string, string> = {};
    let extracted: Record<string, string> = {};
    let truncated = false;
    let failed: VerificationError | null = null;
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error instanceof Error ? error : new VerificationError("Не удалось прочитать фото", 400));
    };
    parser.on("field", (name, value) => {
      if (name === "profileId") {
        profileId = value.trim();
      }
      if (name === "source") {
        source = value.trim();
      }
      if (name === "documentClass") {
        documentClass = value.trim();
      }
      if (name === "confirmed") {
        confirmed = value.trim() === "true";
      }
      if (name === "fields" || name === "extracted") {
        try {
          const parsed = JSON.parse(value) as unknown;
          if (parsed && typeof parsed === "object") {
            const record: Record<string, string> = {};
            for (const [key, item] of Object.entries(parsed as Record<string, unknown>)) {
              if (typeof item === "string") {
                record[key] = item;
              }
            }
            if (name === "fields") {
              fields = record;
            } else {
              extracted = record;
            }
          }
        } catch {
          failed = new VerificationError("Некорректные данные", 400);
        }
      }
    });
    parser.on("file", (name, stream) => {
      if (name !== "documents" && name !== "front" && name !== "back") {
        stream.resume();
        failed = new VerificationError("Добавьте фото документа", 400);
        return;
      }
      const chunks: Buffer[] = [];
      if (name === "front") {
        front = chunks;
      } else if (name === "back") {
        back = chunks;
      } else {
        files.push(chunks);
      }
      stream.on("limit", () => {
        truncated = true;
      });
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    });
    parser.on("error", (error: unknown) => fail(error));
    parser.on("close", () => {
      if (failed) {
        fail(failed);
        return;
      }
      if (truncated) {
        fail(new VerificationError("Фото должно быть не больше 5 МБ", 413));
        return;
      }
      if (settled) {
        return;
      }
      settled = true;
      resolve({
        profileId,
        source,
        files: files.map((chunks) => Buffer.concat(chunks)),
        front: front ? Buffer.concat(front) : null,
        back: back ? Buffer.concat(back) : null,
        documentClass,
        confirmed,
        fields,
        extracted,
      });
    });
    req.pipe(parser);
  });
}

export async function getVerification(owner: AuthOwner, profileId: string): Promise<VerificationView> {
  const profile = await accessibleProfile(owner.id, profileId);
  const view = await readView(profile.id);
  if (view.status === "UNVERIFIED" || view.status === "REJECTED") {
    return { ...view, facts: [] };
  }
  return view;
}

function previewView(
  profile: { id: string; type: "INDIVIDUAL" | "LEGAL_ENTITY" },
  facts: DecidedFact[],
  documentClass: DocumentClass,
  sideMessage: string,
): VerificationView {
  return {
    profileId: profile.id,
    profileType: profile.type,
    status: "UNVERIFIED",
    comment: "",
    documentClass,
    classLabel: CLASS_LABEL[documentClass],
    sideMessage,
    facts: facts.map((fact) => ({
      field: fact.field,
      label: fact.label,
      value: fact.value,
      source: fact.source,
      status: "DRAFT" as const,
      comment: "",
    })),
  };
}

function mergedShot(shots: StructuredShot[]): StructuredShot {
  const ordered = [...shots].sort((left, right) => (left.side === "front" ? -1 : right.side === "front" ? 1 : left.index - right.index));
  const base = { ...ordered[0] };
  const keys = [
    "documentNumber",
    "surname",
    "givenNames",
    "birthDate",
    "sex",
    "nationality",
    "expiryDate",
    "issueDate",
    "issuingAuthority",
    "pesel",
    "blankSeries",
    "vin",
    "registrationNumber",
    "companyName",
    "nip",
    "krs",
    "mrzRaw",
  ] as const;
  for (const shot of ordered.slice(1)) {
    for (const key of keys) {
      if (!base[key] && shot[key]) {
        base[key] = shot[key];
      }
    }
  }
  return base;
}

function factsFromShot(shot: StructuredShot): DecidedFact[] {
  if (shot.documentClass === "residence") {
    return residenceFacts({
      documentTitle: "Karta pobytu",
      cardNumber: shot.documentNumber,
      surname: shot.surname,
      givenNames: shot.givenNames,
      birthDate: shot.birthDate,
      sex: shot.sex,
      nationality: shot.nationality,
      validUntil: shot.expiryDate,
      issueDate: shot.issueDate,
      issuingAuthority: shot.issuingAuthority,
      pesel: shot.pesel || "—",
      mrz: shot.mrzRaw,
    });
  }
  if (shot.documentClass === "identity_card") {
    return identityCardFacts({
      surname: shot.surname,
      givenNames: shot.givenNames,
      nationality: shot.nationality,
      birthDate: shot.birthDate,
      sex: shot.sex,
      documentNumber: shot.documentNumber,
      expiryDate: shot.expiryDate,
      pesel: shot.pesel,
      issuingAuthority: shot.issuingAuthority,
      issueDate: shot.issueDate,
      mrz: shot.mrzRaw,
    });
  }
  if (shot.documentClass === "company") {
    return [
      ["companyName", "Название", shot.companyName],
      ["nip", "NIP", shot.nip],
      ["documentNumber", "Номер документа", shot.krs || shot.documentNumber],
    ].map(([field, label, value]) => ({ field, label, value, source: "COMPANY_DOCUMENT" as const }));
  }
  const source: FactSourceName = shot.documentClass === "id" ? "ID_CARD" : "PASSPORT";
  return [
    ["givenNames", "Имя", shot.givenNames],
    ["surname", "Фамилия", shot.surname],
    ["birthDate", "Дата рождения", canonicalDate(shot.birthDate) || shot.birthDate],
    ["documentNumber", "Номер документа", shot.documentNumber],
    ["expiresAt", "Срок действия", canonicalDate(shot.expiryDate) || shot.expiryDate],
    ["pesel", "PESEL", shot.pesel],
  ].map(([field, label, value]) => ({ field, label, value, source }));
}

export async function recognizeStructured(
  owner: AuthOwner,
  profileId: string,
  files: Buffer[],
  signal?: AbortSignal,
  progress?: (text: string) => void,
): Promise<VerificationView> {
  const profile = await accessibleProfile(owner.id, profileId);
  if (profile.ownerUserId !== owner.id) {
    throw new VerificationError("Загрузить документ может только владелец профиля", 403);
  }
  if (files.length < 1 || files.length > 2) {
    throw new VerificationError("Загрузите одну или две стороны документа", 400);
  }
  const allowed = profile.type === "LEGAL_ENTITY" ? COMPANY_CLASSES : IDENTITY_CLASSES;
  let reading;
  try {
    reading = await readStructuredDocument(asPhotos(files), allowed, signal, progress);
  } catch (error) {
    if (error instanceof VerificationError) {
      throw error;
    }
    throw new VerificationError(error instanceof Error ? error.message : "неопределенный формат", 422);
  }
  return previewView(profile, factsFromShot(mergedShot(reading.shots)), reading.documentClass, reading.sideMessage);
}

function submittedFields(body: Record<string, unknown>): Record<string, string> {
  const fields = body.fields;
  if (!fields || typeof fields !== "object") {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
    if (typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

export async function submitVerification(owner: AuthOwner, body: Record<string, unknown>): Promise<VerificationView> {
  const profileId = typeof body.profileId === "string" ? body.profileId : "";
  const profile = await accessibleProfile(owner.id, profileId);
  if (profile.ownerUserId !== owner.id) {
    throw new VerificationError("Отправить проверку может только владелец профиля", 403);
  }
  const existing = await prisma.profileFact.findMany({ where: { profileId: profile.id } });
  if (existing.length === 0) {
    throw new VerificationError("Сначала загрузите документ", 400);
  }
  const extracted: Record<string, string> = {};
  for (const fact of existing) {
    if (fact.source !== "MANUAL") {
      extracted[fact.field] = fact.value;
    }
  }
  const submitted = { ...extracted, ...submittedFields(body) };
  const documentKind = existing.find((fact) => fact.field === "_documentKind")?.value ?? "unknown";
  const sideError = existing.find((fact) => fact.field === "_sideError")?.value ?? "";
  if (documentKind === "residence" || documentKind === "identity_card") {
    if (body.confirmed !== true) {
      throw new VerificationError("Подтвердите, что данные отображаются корректно", 400);
    }
    const documents = await prisma.document.findMany({
      where: { profileId: profile.id, docType: { in: IDENTITY_TYPES } },
    });
    return savePacket(
      profile,
      "PENDING",
      "",
      documentKind === "residence" ? residenceFacts(submitted, extracted) : identityCardFacts(submitted, extracted),
      { documentKind, sideError: "" },
      documents.map((document) => ({ bytes: Buffer.alloc(0), fileUrl: document.fileUrl })),
    );
  }
  const user = await prisma.user.findUnique({ where: { id: profile.ownerUserId } });
  const decision =
    profile.type === "INDIVIDUAL"
      ? decideIndividual({
          documentKind: documentKind === "passport" || documentKind === "id" || documentKind === "other" ? documentKind : "unknown",
          sideError: sideError === "missing" || sideError === "mismatch" || sideError === "name" ? sideError : "",
          extracted,
          submitted,
          accountPesel: user?.pesel ?? "",
          accountBirthDate: user?.birthDate ?? "",
        })
      : decideCompany({
          documentKind: documentKind === "krs" || documentKind === "ceidg" || documentKind === "other" ? documentKind : "unknown",
          extracted,
          submitted,
          accountNip: profile.taxId ?? user?.nip ?? "",
          accountName: user?.vatName || user?.companyName || profile.name,
        });
  const documents = await prisma.document.findMany({
    where: { profileId: profile.id, docType: { in: IDENTITY_TYPES } },
  });
  return savePacket(
    profile,
    decision.status,
    decision.comment,
    decision.facts,
    { documentKind, sideError },
    documents.map((document) => ({ bytes: Buffer.alloc(0), fileUrl: document.fileUrl })),
  );
}

export async function submitUploadedVerification(
  owner: AuthOwner,
  input: {
    profileId: string;
    documentClass: string;
    confirmed: boolean;
    fields: Record<string, string>;
    extracted: Record<string, string>;
    files: Buffer[];
  },
): Promise<VerificationView> {
  const profile = await accessibleProfile(owner.id, input.profileId);
  if (profile.ownerUserId !== owner.id) {
    throw new VerificationError("Отправить проверку может только владелец профиля", 403);
  }
  if (!input.confirmed) {
    throw new VerificationError("Подтвердите, что данные отображаются корректно", 400);
  }
  if (input.files.length < 1) {
    throw new VerificationError("Сначала загрузите документ", 400);
  }
  const known = new Set<string>([...IDENTITY_CLASSES, ...COMPANY_CLASSES]);
  if (!known.has(input.documentClass)) {
    throw new VerificationError("неопределенный формат", 422);
  }
  const documentClass = input.documentClass as DocumentClass;
  const photos = asPhotos(input.files);
  const storedPhotos = await storePhotos(profile.id, photos);
  const user = await prisma.user.findUnique({ where: { id: profile.ownerUserId } });
  let facts: DecidedFact[];
  let outcome: VerificationOutcome = "PENDING";
  let comment = "";
  if (documentClass === "residence") {
    facts = residenceFacts(input.fields, input.extracted);
  } else if (documentClass === "identity_card") {
    facts = identityCardFacts(input.fields, input.extracted);
  } else if (documentClass === "company") {
    const decision = decideCompany({
      documentKind: "krs",
      extracted: input.extracted,
      submitted: input.fields,
      accountNip: profile.taxId ?? user?.nip ?? "",
      accountName: user?.vatName || user?.companyName || profile.name,
    });
    facts = decision.facts;
    outcome = decision.status;
    comment = decision.comment;
  } else {
    const decision = decideIndividual({
      documentKind: documentClass === "id" ? "id" : "passport",
      sideError: "",
      extracted: input.extracted,
      submitted: input.fields,
      accountPesel: user?.pesel ?? "",
      accountBirthDate: user?.birthDate ?? "",
    });
    facts = decision.facts;
    outcome = decision.status;
    comment = decision.comment;
  }
  if (facts.some((fact) => fact.source === "MANUAL") && outcome !== "REJECTED") {
    if (outcome === "VERIFIED") {
      outcome = "PENDING";
    }
    if (!comment) {
      comment = "Исправлено пользователем";
    }
  }
  const documentKind =
    documentClass === "residence"
      ? "residence"
      : documentClass === "identity_card"
        ? "identity_card"
        : documentClass === "id"
          ? "id"
          : documentClass === "company"
            ? "krs"
            : "passport";
  return savePacket(profile, outcome, comment, facts, { documentKind, sideError: "" }, storedPhotos);
}

export async function assertCarAllowed(ownerId: string, profileId: string, ownerName: string | null): Promise<string> {
  const profile = profileId
    ? await accessibleProfile(ownerId, profileId)
    : await prisma.profile.findFirst({
        where: { ownerUserId: ownerId },
        orderBy: { createdAt: "asc" },
      });
  if (!profile) {
    throw new VerificationError("Сначала откройте профиль в личном офисе", 403);
  }
  if (ownerName !== null) {
    const facts = await prisma.profileFact.findMany({ where: { profileId: profile.id } });
    const value = (field: string) => facts.find((fact) => fact.field === field)?.value ?? "";
    const people = [`${value("givenNames")} ${value("surname")}`.trim(), value("representativeName")].filter(
      (name) => name.length > 0,
    );
    const company = value("companyName");
    const personOk = people.some((name) => namesMatch(ownerName, name));
    const companyOk = company.length > 0 && orgMatch(ownerName, company);
    if ((people.length > 0 || company.length > 0) && !personOk && !companyOk) {
      const shown = [...people, company].filter((name) => name.length > 0).join(", ") || "нет данных";
      throw new VerificationError(
        `Владелец в техпаспорте не совпадает с данными профиля. В техпаспорте: ${ownerName}. В профиле: ${shown}.`,
        400,
      );
    }
  }
  const document = await prisma.document.findFirst({
    where: { profileId: profile.id, docType: { in: IDENTITY_TYPES } },
    orderBy: { createdAt: "desc" },
  });
  return document?.fileUrl ?? "verified-profile";
}
