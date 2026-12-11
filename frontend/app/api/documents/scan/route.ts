import { NextResponse } from "next/server";
import {
  mergeDocuments,
  normalizeExtraction,
  sniffImageMime,
  type CardSide,
} from "@document-parser/scan";
import {
  recognizeDocumentSide,
  ScanConfigError,
  ScanProviderError,
} from "@/lib/recognize-document";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;

type SkipReason = "empty" | "not_an_image" | "not_a_document";

type Prepared =
  | { kind: "absent" }
  | { kind: "too_large" }
  | { kind: "skip"; reason: SkipReason }
  | { kind: "file"; mime: "image/jpeg" | "image/png" | "image/webp"; bytes: Uint8Array };

async function readSide(form: FormData, side: CardSide): Promise<Prepared> {
  const value = form.get(side);
  if (value === null) return { kind: "absent" };
  if (typeof value === "string" || typeof value.arrayBuffer !== "function") {
    return { kind: "skip", reason: "not_an_image" };
  }
  const bytes = new Uint8Array(await value.arrayBuffer());
  if (bytes.byteLength === 0) return { kind: "skip", reason: "empty" };
  if (bytes.byteLength > MAX_BYTES) return { kind: "too_large" };
  const mime = sniffImageMime(bytes);
  if (!mime) return { kind: "skip", reason: "not_an_image" };
  return { kind: "file", mime, bytes };
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Загрузите фото документа." }, { status: 400 });
  }

  const front = await readSide(form, "front");
  const back = await readSide(form, "back");
  const prepared = [
    { side: "front" as const, value: front },
    { side: "back" as const, value: back },
  ];

  if (prepared.every((item) => item.value.kind === "absent")) {
    return NextResponse.json({ error: "Загрузите фото документа." }, { status: 400 });
  }
  if (prepared.some((item) => item.value.kind === "too_large")) {
    return NextResponse.json(
      { error: "Файл слишком большой. Нужна фотография до 8 МБ." },
      { status: 400 },
    );
  }

  const skipped: Array<{ side: CardSide; reason: SkipReason }> = [];
  const files: Array<{
    side: CardSide;
    mime: "image/jpeg" | "image/png" | "image/webp";
    bytes: Uint8Array;
  }> = [];

  for (const item of prepared) {
    if (item.value.kind === "skip") {
      skipped.push({ side: item.side, reason: item.value.reason });
    } else if (item.value.kind === "file") {
      files.push({ side: item.side, mime: item.value.mime, bytes: item.value.bytes });
    }
  }

  if (files.length === 0) {
    return NextResponse.json({ documents: [], skipped });
  }

  const extracted = [];
  try {
    for (const file of files) {
      const payload = await recognizeDocumentSide(file);
      const document = normalizeExtraction(payload, file.side);
      if (!document) skipped.push({ side: file.side, reason: "not_a_document" });
      else extracted.push(document);
    }
  } catch (error) {
    if (error instanceof ScanConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof ScanProviderError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    console.error("document scan failed");
    return NextResponse.json({ error: "Не удалось распознать документ." }, { status: 502 });
  }

  return NextResponse.json({
    documents: mergeDocuments(extracted),
    skipped,
  });
}
