import { execFile } from "child_process";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { parseMrz, type MrzCut } from "./registration-recognition";

export type LocalClass =
  | "residence"
  | "identity_card"
  | "passport_by"
  | "passport_ua"
  | "passport_pl"
  | "registration"
  | "registration_temporary"
  | "company";

export type LocalHit = {
  documentClass: LocalClass;
  key: string;
  mrzRaw: string;
  mrzCut: MrzCut | null;
  blankRaw: string;
  numberRaw: string;
};

function compactMrz(line: string): string {
  return line
    .toUpperCase()
    .replace(/[‹«»]/g, "<")
    .replace(/[^A-Z0-9<]/g, "");
}

function fold(value: string): string {
  return value
    .toUpperCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function td1Hit(compact: string): LocalHit | null {
  if (!/^(IRPOL|I<POL|IDPOL)/.test(compact) || compact.length < 14) {
    return null;
  }
  const cut = parseMrz(compact);
  const number = cut.checkOk ? cut.number : "";
  return {
    documentClass: compact.startsWith("IDPOL") ? "identity_card" : "residence",
    key: number.length === 9 ? number : "",
    mrzRaw: compact,
    mrzCut: cut.found ? cut : null,
    blankRaw: "",
    numberRaw: number,
  };
}

function passportHit(lines: string[]): LocalHit | null {
  const compactLines = lines.map(compactMrz).filter((line) => line.length > 0);
  const name = compactLines.find((line) => /^(P<BLR|P<UKR|P<POL)/.test(line));
  if (!name) {
    return null;
  }
  const documentClass = name.startsWith("P<BLR") ? "passport_by" : name.startsWith("P<UKR") ? "passport_ua" : "passport_pl";
  const numberLine = compactLines.find((line) => line.length >= 40 && line.includes("<") && !line.startsWith("P"));
  const cut = parseMrz(numberLine ?? "");
  const number = cut.format === "td3" && cut.checkOk ? cut.number : "";
  return {
    documentClass,
    key: number.length >= 5 ? number : "",
    mrzRaw: compactLines.join("\n"),
    mrzCut: cut.found ? cut : null,
    blankRaw: "",
    numberRaw: number,
  };
}

function seriesLetters(value: string): string {
  return value.replace(/0/g, "O").replace(/1/g, "I").replace(/2/g, "Z").replace(/5/g, "S").replace(/6/g, "G").replace(/8/g, "B");
}

function blankFrom(text: string): { raw: string; key: string } {
  const direct = text.match(/\b(DR|PC)\s*\/\s*([A-Z0-9]{2,4})\s*(\d{5,8})\b/);
  if (direct) {
    const series = seriesLetters(direct[2]);
    if (/^[A-Z]{2,4}$/.test(series)) {
      return { raw: `${direct[1]}/${series} ${direct[3]}`, key: `${direct[1]}${series}${direct[3]}` };
    }
  }
  const loose = text.match(/\bSERIA\s+((?:DR|PC)[A-Z0-9/]{2,6})\s+(\d{5,8})\b/);
  if (!loose) {
    return { raw: "", key: "" };
  }
  let token = loose[1];
  if (/^(DR|PC)[I1]/.test(token) && !token.includes("/")) {
    token = `${token.slice(0, 2)}/${token.slice(3)}`;
  }
  const parts = token.match(/^(DR|PC)\/([A-Z0-9]{2,4})$/);
  if (!parts) {
    return { raw: "", key: "" };
  }
  const series = seriesLetters(parts[2]);
  if (!/^[A-Z]{2,4}$/.test(series)) {
    return { raw: "", key: "" };
  }
  return { raw: `SERIA ${parts[1]}/${series} ${loose[2]}`, key: `${parts[1]}${series}${loose[2]}` };
}

function registrationHit(text: string): LocalHit | null {
  const temporary = text.includes("POZWOLENIE CZASOWE");
  const permanent = /SERIA\s+DR/.test(text) || text.includes("DOWOD REJESTRACYJNY");
  if (!temporary && !permanent) {
    return null;
  }
  const blank = blankFrom(text);
  return {
    documentClass: temporary ? "registration_temporary" : "registration",
    key: blank.key.length >= 6 ? blank.key : "",
    mrzRaw: "",
    mrzCut: null,
    blankRaw: blank.raw,
    numberRaw: "",
  };
}

function companyHit(text: string): LocalHit | null {
  if (!/\b(KRS|CEIDG|NIP)\b/.test(text)) {
    return null;
  }
  const nip = text.match(/\bNIP\D{0,8}(\d{3})\D?(\d{3})\D?(\d{2})\D?(\d{2})\b/);
  const krs = text.match(/\bKRS\D{0,8}(\d{10})\b/);
  const key = nip ? `${nip[1]}${nip[2]}${nip[3]}${nip[4]}` : krs?.[1] ?? "";
  return {
    documentClass: "company",
    key,
    mrzRaw: "",
    mrzCut: null,
    blankRaw: "",
    numberRaw: key,
  };
}

/** Class and key from already recognized lines. A key means the model is not needed. */
export function matchLocalText(lines: string[]): LocalHit | null {
  for (const line of lines) {
    const hit = td1Hit(compactMrz(line));
    if (hit) {
      return hit;
    }
  }
  const passport = passportHit(lines);
  if (passport) {
    return passport;
  }
  const folded = fold(lines.join("\n"));
  return registrationHit(folded) ?? companyHit(folded);
}

/** Printed card or passport number on a side that has no MRZ. */
export function printedNumber(lines: string[]): string {
  const exact = fold(lines.join("\n")).match(/\b([A-Z]{2}\d{7}|[A-Z]{3}\d{6})\b/);
  if (exact) {
    return exact[1];
  }
  for (const line of lines) {
    const compact = line.toUpperCase().replace(/[•●]/g, "");
    const noisy = compact.match(/([A-Z])[^A-Z0-9]{0,2}([A-Z#])\s*(\d{7})\b/);
    if (!noisy) {
      continue;
    }
    const second = noisy[2] === "#" ? noisy[1] : noisy[2];
    if (/^[A-Z]$/.test(second)) {
      return `${noisy[1]}${second}${noisy[3]}`;
    }
  }
  return "";
}

function execFileText(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 4000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

/** Reads lines with the system text recognizer. Returns an empty list when it cannot. */
export async function readLocalLines(bytes: Buffer): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), "taxi-ocr-"));
  const source = join(dir, "source");
  const prepared = join(dir, "prepared.jpg");
  try {
    await writeFile(source, bytes);
    await execFileText("sips", ["-s", "format", "jpeg", "-Z", "1400", source, "--out", prepared]);
    const binary = join(__dirname, "..", "bin", "ocr-lines");
    const text = await execFileText(binary, [prepared]);
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    return [];
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
