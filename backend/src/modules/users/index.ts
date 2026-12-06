/**
 * Registered accounts only. Passengers have no account and review a car by QR.
 * Физлицо: one account, may be both driver and owner.
 * Юрлицо / сервис: free registration. Paid connection is not collected here.
 */

export type UserId = string;

export const INDIVIDUAL_ROLES = ["driver", "owner"] as const;
export type IndividualRole = (typeof INDIVIDUAL_ROLES)[number];

export const SERVICE_TYPES = ["мойка", "шиномонтаж", "осмотр", "озонация"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export interface IndividualAccount {
  readonly kind: "individual";
  readonly id: UserId;
  readonly fullName: string;
  readonly email: string;
  readonly phone?: string;
  readonly roles: readonly IndividualRole[];
  readonly createdAt: string;
}

export interface LegalEntityAccount {
  readonly kind: "legal_entity";
  readonly id: UserId;
  readonly companyName: string;
  readonly services: readonly ServiceType[];
  readonly stationAddress?: string;
  /** Always false here. Connection is paid outside this skeleton. */
  readonly connectionPaid: false;
  readonly createdAt: string;
}

export type RegisteredUser = IndividualAccount | LegalEntityAccount;

export interface RegisterIndividualInput {
  fullName: string;
  email: string;
  roles: readonly IndividualRole[];
  phone?: string;
}

export interface RegisterLegalEntityInput {
  companyName: string;
  services?: readonly ServiceType[];
  stationAddress?: string;
}

export const userRoutes = {
  "POST /users/individuals": "registerIndividual",
  "POST /users/services": "registerLegalEntity",
  "GET /users/:id": "getUser",
} as const;

const users = new Map<UserId, RegisteredUser>();
const emails = new Map<string, UserId>();

let sequence = 0;

function nextId(): UserId {
  sequence += 1;
  return `usr_${sequence.toString(36)}`;
}

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${field} is required`);
  }
  return trimmed;
}

function uniqueAllowed<T extends string>(
  values: readonly T[],
  allowed: readonly T[],
  field: string,
): T[] {
  const unique: T[] = [];
  for (const value of values) {
    if (!(allowed as readonly string[]).includes(value)) {
      throw new Error(`Unknown ${field}: ${String(value)}`);
    }
    if (!unique.includes(value)) {
      unique.push(value);
    }
  }
  return unique;
}

export function registerIndividual(input: RegisterIndividualInput): IndividualAccount {
  const fullName = requiredText(input.fullName, "fullName");
  const email = requiredText(input.email, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("email is invalid");
  }
  if (emails.has(email)) {
    throw new Error("email is already registered");
  }
  const roles = uniqueAllowed(input.roles, INDIVIDUAL_ROLES, "individual role");
  if (roles.length === 0) {
    throw new Error("An individual account needs at least one role");
  }

  const account: IndividualAccount = {
    kind: "individual",
    id: nextId(),
    fullName,
    email,
    roles,
    createdAt: new Date().toISOString(),
    ...(input.phone === undefined ? {} : { phone: requiredText(input.phone, "phone") }),
  };
  users.set(account.id, account);
  emails.set(email, account.id);
  return account;
}

export function registerLegalEntity(input: RegisterLegalEntityInput): LegalEntityAccount {
  const companyName = requiredText(input.companyName, "companyName");
  const services = uniqueAllowed(input.services ?? [], SERVICE_TYPES, "service type");
  const account: LegalEntityAccount = {
    kind: "legal_entity",
    id: nextId(),
    companyName,
    services,
    connectionPaid: false,
    createdAt: new Date().toISOString(),
    ...(input.stationAddress === undefined
      ? {}
      : { stationAddress: requiredText(input.stationAddress, "stationAddress") }),
  };
  users.set(account.id, account);
  return account;
}

export function getUser(id: UserId): RegisteredUser | undefined {
  return users.get(id);
}

export function requireUser(id: UserId): RegisteredUser {
  const user = users.get(id);
  if (!user) {
    throw new Error(`User not found: ${id}`);
  }
  return user;
}

export function requireIndividual(id: UserId): IndividualAccount {
  const user = requireUser(id);
  if (user.kind !== "individual") {
    throw new Error("Only an individual account can own a taxi car");
  }
  return user;
}

/** Registering a car also records the owner role on that same individual account. */
export function markAsCarOwner(id: UserId): IndividualAccount {
  const user = requireIndividual(id);
  if (user.roles.includes("owner")) {
    return user;
  }
  const updated: IndividualAccount = { ...user, roles: [...user.roles, "owner"] };
  users.set(id, updated);
  return updated;
}

export function listUsers(): readonly RegisteredUser[] {
  return [...users.values()];
}
