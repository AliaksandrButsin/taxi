export type PeselSex = "мужской" | "женский";

export type PeselDecode =
  | { ok: true; birthDate: string; sex: PeselSex }
  | { ok: false; reason: "incomplete" | "date" | "checksum" };

const WEIGHTS = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3] as const;

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/** Century is encoded in the month: +0 1900s, +20 2000s, +40 2100s, +60 2200s, +80 1800s. */
function birthParts(digits: string): { year: number; month: number; day: number } | null {
  const yearPart = Number(digits.slice(0, 2));
  const codedMonth = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  const centuries: Array<[number, number, number]> = [
    [1, 12, 1900],
    [21, 32, 2000],
    [41, 52, 2100],
    [61, 72, 2200],
    [81, 92, 1800],
  ];
  const match = centuries.find(([min, max]) => codedMonth >= min && codedMonth <= max);
  if (!match) {
    return null;
  }
  const month = codedMonth - (match[0] - 1);
  const year = match[2] + yearPart;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function checksumOk(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < WEIGHTS.length; index += 1) {
    sum += WEIGHTS[index] * Number(digits[index]);
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(digits[10]);
}

/**
 * Standard PESEL: YYMMDD with the century code in the month, sex from the 10th digit
 * (odd male, even female), and the 11th control digit.
 */
export function decodePesel(value: string): PeselDecode {
  const digits = digitsOnly(value);
  if (!/^\d{11}$/.test(digits)) {
    return { ok: false, reason: "incomplete" };
  }
  const birth = birthParts(digits);
  if (!birth) {
    return { ok: false, reason: "date" };
  }
  if (!checksumOk(digits)) {
    return { ok: false, reason: "checksum" };
  }
  const sexDigit = Number(digits[9]);
  const day = String(birth.day).padStart(2, "0");
  const month = String(birth.month).padStart(2, "0");
  return {
    ok: true,
    birthDate: `${day}.${month}.${birth.year}`,
    sex: sexDigit % 2 === 1 ? "мужской" : "женский",
  };
}

const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7] as const;

export function normalizeNip(value: string): string | null {
  const digits = digitsOnly(value);
  if (!/^\d{10}$/.test(digits)) {
    return null;
  }
  let sum = 0;
  for (let index = 0; index < NIP_WEIGHTS.length; index += 1) {
    sum += NIP_WEIGHTS[index] * Number(digits[index]);
  }
  const check = sum % 11;
  if (check === 10 || check !== Number(digits[9])) {
    return null;
  }
  return digits;
}
