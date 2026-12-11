import { randomUUID } from "crypto";
import type { AuthOwner } from "./cars-http";
import { prisma } from "./cars-http";
import { registerAccount, type ProfileType } from "./modules/users";
import { previewVat, ProfileError } from "./profile-http";

export class RegisterError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function translate(error: unknown): RegisterError {
  const message = error instanceof Error ? error.message : "";
  if (message === "PESEL is required") {
    return new RegisterError("Нельзя завершить регистрацию физлица без PESEL", 400);
  }
  if (message === "PESEL is invalid") {
    return new RegisterError("PESEL некорректный", 400);
  }
  if (message === "PESEL must be empty when noPesel is set") {
    return new RegisterError("Уберите PESEL или снимите галочку «Нет PESEL»", 400);
  }
  if (message === "NIP is required") {
    return new RegisterError("Нельзя завершить регистрацию юрлица без NIP", 400);
  }
  if (message === "NIP is invalid") {
    return new RegisterError("NIP некорректный", 400);
  }
  if (message === "companyName is required") {
    return new RegisterError("Подтвердите данные компании", 400);
  }
  if (message === "email is already registered" || message === "user already exists") {
    return new RegisterError("Профиль уже создан", 409);
  }
  if (message === "A profile without PESEL cannot activate this role") {
    return new RegisterError("Без PESEL эту роль активировать нельзя", 400);
  }
  if (error instanceof ProfileError) {
    return new RegisterError(error.message, error.status);
  }
  return new RegisterError("Не удалось завершить регистрацию", 500);
}

function personType(value: unknown): ProfileType {
  if (value === "INDIVIDUAL" || value === "LEGAL_ENTITY") {
    return value;
  }
  throw new RegisterError("Выберите тип лица", 400);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Creates the signed-in user and their first owned profile from the registration form. */
export async function registerSignedUpUser(owner: AuthOwner, body: unknown) {
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const type = personType(record.personType);
  const email = owner.email ?? "";
  if (!email) {
    throw new RegisterError("У аккаунта нет почты", 400);
  }
  const owned = await prisma.profile.count({ where: { ownerUserId: owner.id } });
  if (owned > 0) {
    throw new RegisterError("Профиль уже создан", 409);
  }

  let companyName = text(record.companyName);
  let companyAddress = text(record.companyAddress);
  let workingAddress = "";
  let registrationDate = "";
  let vatStatus = "";
  let vatRegon = "";
  let nip = text(record.nip);
  if (type === "LEGAL_ENTITY") {
    if (record.confirmed !== true) {
      throw new RegisterError("Подтвердите данные компании", 400);
    }
    const preview = await previewVat(nip);
    if (!preview.found) {
      throw new RegisterError("В белом списке VAT не найден", 400);
    }
    nip = preview.nip;
    companyName = preview.name;
    companyAddress = preview.address;
    workingAddress = preview.workingAddress;
    registrationDate = preview.registrationDate;
    vatStatus = preview.status;
    vatRegon = preview.regon;
  }

  let account;
  try {
    account = registerAccount({
      id: owner.id,
      email,
      personType: type,
      pesel: text(record.pesel),
      noPesel: record.noPesel === true,
      nip,
      companyName,
      companyAddress,
      workingAddress,
      registrationDate,
      vatStatus,
      vatRegon,
    });
  } catch (error) {
    throw translate(error);
  }

  const userData = {
    kind: account.identity.kind,
    fullName: account.user.fullName,
    pesel: account.identity.pesel,
    nip: account.identity.nip,
    companyName: account.identity.companyName,
    vatName: account.identity.companyName,
    vatStatus: account.identity.vatStatus,
    vatAddress: account.identity.vatAddress,
    vatWorkingAddress: account.identity.vatWorkingAddress,
    vatRegistrationDate: account.identity.vatRegistrationDate,
    vatRegon: account.identity.vatRegon,
    vatFetchedAt: type === "LEGAL_ENTITY" ? new Date() : null,
    birthDate: account.identity.birthDate,
    sex: account.identity.sex,
    roles: [] as string[],
  };
  try {
    await prisma.user.upsert({
      where: { id: owner.id },
      update: { ...userData, email },
      create: { id: owner.id, email, ...userData },
    });
  } catch {
    await prisma.user.upsert({
      where: { id: owner.id },
      update: userData,
      create: { id: owner.id, ...userData },
    });
  }
  const profile = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${owner.id}))`;
    const already = await tx.profile.count({ where: { ownerUserId: owner.id } });
    if (already > 0) {
      throw new RegisterError("Профиль уже создан", 409);
    }
    return tx.profile.create({
      data: {
        type: account.profile.type,
        ownerUserId: owner.id,
        name: account.profile.name,
        taxId: account.profile.taxId,
        isAnonymous: account.profile.isAnonymous,
        hasPesel: account.profile.hasPesel,
        members: {
          create: {
            id: randomUUID(),
            userId: owner.id,
            memberRole: "OWNER",
            permissions: [...account.member.permissions],
          },
        },
      },
    });
  });
  return {
    userId: owner.id,
    profileId: profile.id,
    profileType: profile.type,
    name: profile.name,
    isAnonymous: profile.isAnonymous,
    hasPesel: profile.hasPesel,
    birthDate: account.identity.birthDate,
    sex: account.identity.sex,
    nip: account.identity.nip,
    companyName: account.identity.companyName,
  };
}
