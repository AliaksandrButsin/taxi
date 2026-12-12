import { PortalError } from "@/lib/server/errors";
import type { RegistrationDraft } from "@/lib/registration";

type Photo = { bytes: Uint8Array; mediaType: string };

function notSent(): never {
  throw new PortalError("Отправка документов и фото отключена.", 503);
}

export async function classifyPhotos(
  _photos: Photo[],
): Promise<Array<"registration" | "identity" | "car" | "unknown">> {
  notSent();
}

export async function recognizeRegistration(_front: Photo, _back: Photo): Promise<RegistrationDraft> {
  notSent();
}

export async function editCarPhoto(
  _photo: Photo,
  _prompt: string,
): Promise<{ bytes: Uint8Array; mediaType: string }> {
  notSent();
}
