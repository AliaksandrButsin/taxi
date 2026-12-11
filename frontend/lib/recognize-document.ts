/**
 * Вызов модели зрения. Ключ только из окружения:
 * DOCUMENT_SCAN_API_KEY (см. frontend/.env.example).
 * DOCUMENT_SCAN_API_BASE — необязательно, по умолчанию https://api.openai.com/v1
 * DOCUMENT_SCAN_MODEL — необязательно, по умолчанию gpt-4o
 */

const SYSTEM_PROMPT = `You extract fields from one photo of one identity document.
Return a single JSON object and nothing else.

Accept only these documents:
- Polish temporary residence card (karta pobytu, zezwolenie na pobyt czasowy): documentType "karta_pobytu"
- Polish permanent residence card (pobyt stały): documentType "karta_stalego_pobytu"
- EU long-term resident card (karta rezydenta długoterminowego UE): documentType "karta_rezydenta_ue"
- Belarusian passport: documentType "passport_blr"
- Ukrainian passport: documentType "passport_ukr"
- Polish passport: documentType "passport_pol"
- Polish ID card (dowód osobisty): documentType "dowod_osobisty"

If the photo is not one of these, or you cannot tell, return {"accepted": false}.
Do not scan other files or other document kinds.

If it is one of these, return {"accepted": true, "document": { ...fields }}.

Rules:
- Copy only text visible on this photo. Use null when a field is blank, missing, covered, or unreadable. Never guess, translate, or fill a value from prior knowledge.
- Dates are YYYY-MM-DD or null.
- documentNumber is the number printed on the document, or null.
- mrz is an array of MRZ lines exactly as printed, or null when this side has no MRZ.
- sex is M or F when printed that way, otherwise the printed value, or null.
- heightCm is an integer number of centimetres, or null.
- parentsForenames is an array of the parents' given names, or null.
- cardAccessNumber, pesel, personalNumber and recordNumber are printed identifiers, or null.
- permitType is the Polish permit line as printed on a residence card, or null.
- Omit nothing you can read; do not add a field that is not visible.

Residence-card fields: documentType, documentTitle, permitType, country, documentNumber, surname, forenames, sex, nationality, dateOfBirth, dateOfExpiry, cardAccessNumber, remarks, dateOfIssue, issuingAuthority, placeOfBirth, countryOfBirth, addressOfRegistration, pesel, eyeColour, heightCm, parentsForenames, mrz.
Passport fields: documentType, documentTitle, country, documentNumber, surname, forenames, sex, nationality, dateOfBirth, placeOfBirth, dateOfIssue, dateOfExpiry, issuingAuthority, personalNumber, recordNumber, pesel, mrz.
Polish ID fields: documentType, documentTitle, country, documentNumber, surname, forenames, familyName, sex, nationality, dateOfBirth, placeOfBirth, pesel, dateOfIssue, dateOfExpiry, issuingAuthority, parentsForenames, mrz.`;

export class ScanConfigError extends Error {
  constructor() {
    super(
      "Распознавание не настроено: задайте DOCUMENT_SCAN_API_KEY в окружении сервера.",
    );
    this.name = "ScanConfigError";
  }
}

export class ScanProviderError extends Error {
  constructor() {
    super("Не удалось распознать документ.");
    this.name = "ScanProviderError";
  }
}

function apiKey(): string {
  const key = process.env.DOCUMENT_SCAN_API_KEY?.trim();
  if (!key) throw new ScanConfigError();
  return key;
}

function completionsUrl(): string {
  const base = (process.env.DOCUMENT_SCAN_API_BASE || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  return `${base}/chat/completions`;
}

function modelName(): string {
  return process.env.DOCUMENT_SCAN_MODEL?.trim() || "gpt-4o";
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part) {
        const text = (part as { text?: unknown }).text;
        return typeof text === "string" ? text : "";
      }
      return "";
    })
    .join("");
}

function parseModelJson(text: string): unknown {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(trimmed);
}

export async function recognizeDocumentSide(input: {
  mime: string;
  bytes: Uint8Array;
  side: "front" | "back";
}): Promise<unknown> {
  const key = apiKey();
  const body = {
    model: modelName(),
    temperature: 0,
    max_tokens: 2000,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `Photo side: ${input.side}. Read only this image and return JSON.`,
          },
          {
            type: "image_url",
            image_url: {
              url: `data:${input.mime};base64,${Buffer.from(input.bytes).toString("base64")}`,
              detail: "high",
            },
          },
        ],
      },
    ],
  };

  let response: Response;
  try {
    response = await fetch(completionsUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    console.error("document scan request failed", error instanceof Error ? error.name : "error");
    throw new ScanProviderError();
  }

  if (!response.ok) {
    console.error("document scan provider status", response.status);
    throw new ScanProviderError();
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ScanProviderError();
  }

  const content =
    payload &&
    typeof payload === "object" &&
    "choices" in payload &&
    Array.isArray((payload as { choices?: unknown }).choices)
      ? (payload as { choices: Array<{ message?: { content?: unknown } }> }).choices[0]
          ?.message?.content
      : undefined;

  try {
    return parseModelJson(messageText(content));
  } catch {
    throw new ScanProviderError();
  }
}
