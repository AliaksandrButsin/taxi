const API_BASE = (process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000").replace(/\/$/, "");

export const PENDING_REGISTRATION_KEY = "taxi-pending-registration";

export type PersonType = "INDIVIDUAL" | "LEGAL_ENTITY";

export type CompanyPreview =
  | { found: false; nip: string }
  | {
      found: true;
      nip: string;
      name: string;
      status: string;
      address: string;
      workingAddress: string;
      registrationDate: string;
      regon: string;
    };

export type RegistrationDraft = {
  personType: PersonType;
  pesel: string;
  noPesel: boolean;
  nip: string;
  confirmed: boolean;
};

export type RegistrationResult = {
  userId: string;
  profileId: string;
  profileType: PersonType;
  name: string;
  isAnonymous: boolean;
  hasPesel: boolean;
  birthDate: string | null;
  sex: "мужской" | "женский" | null;
  nip: string | null;
  companyName: string | null;
};

async function read(response: Response, fallback: string): Promise<unknown> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? fallback);
  }
  return payload;
}

export async function previewCompany(nip: string): Promise<CompanyPreview> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/register/vat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nip }),
    });
  } catch {
    throw new Error("Белый список VAT не ответил");
  }
  const payload = await read(response, "Не удалось подтянуть данные компании");
  if (typeof payload !== "object" || payload === null || !("found" in payload)) {
    throw new Error("Не удалось подтянуть данные компании");
  }
  return payload as CompanyPreview;
}

export async function completeRegistration(token: string, draft: RegistrationDraft): Promise<RegistrationResult> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/register`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
  } catch {
    throw new Error("Не удалось связаться с сервером");
  }
  const payload = await read(response, "Не удалось завершить регистрацию");
  return payload as RegistrationResult;
}

export function savePendingRegistration(draft: RegistrationDraft): void {
  sessionStorage.setItem(PENDING_REGISTRATION_KEY, JSON.stringify(draft));
}

export function clearPendingRegistration(): void {
  sessionStorage.removeItem(PENDING_REGISTRATION_KEY);
}

export function takePendingRegistration(): RegistrationDraft | null {
  const raw = sessionStorage.getItem(PENDING_REGISTRATION_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as RegistrationDraft;
    if (parsed.personType !== "INDIVIDUAL" && parsed.personType !== "LEGAL_ENTITY") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
