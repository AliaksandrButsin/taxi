import { createServer, type IncomingMessage, type ServerResponse } from "http";
import Busboy from "busboy";
import {
  CarUploadError,
  createCarFromUpload,
  getPublicCar,
  listPublicCars,
  listPublicReviews,
  photoMediaType,
  type AuthOwner,
  type PhotoUpload,
} from "./cars-http";
import {
  RegistrationError,
  assertCarPhotoPlates,
  assertSameVehicle,
  confirmedFromFields,
  recognizeExtraDocuments,
  recognizePolishRegistration,
} from "./registration-recognition";
import { ProfileError, dispatchProfile, previewVat } from "./profile-http";
import { VerificationError, assertCarAllowed } from "./verification-http";
import { ADD_CAR_CLASSES, CAR_PHOTO_CLASSES, screenUploads } from "./document-agent";
import { RegisterError, registerSignedUpUser } from "./register-http";
import { ReviewError, dispatchReviews } from "./reviews-http";
import { WorkspaceError, listWorkspaceViews } from "./workspaces-http";
import {
  MembersError,
  deleteProfileMember,
  getProfileMembers,
  inviteProfileMember,
  updateProfileMember,
} from "./members-http";

const PORT = Number(process.env.PORT ?? "4000");
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 80 * 1024 * 1024;
const MAX_CAR_PHOTOS = 12;
const MAX_OTHER_DOCUMENTS = 4;
const MAX_DOCUMENTS = 15;
const MAX_IDENTITY_DOCUMENTS = 2;
const FILE_FIELDS = [
  "registrationFront",
  "registrationBack",
  "registrationCertificate",
  "ownerPassport",
] as const;
const TEXT_FIELDS = [
  "rodoAccepted",
  "confirmed",
  "year",
  "ownerName",
  "pesel",
  "postalCode",
  "city",
  "street",
  "building",
  "secondOwnerName",
  "secondPesel",
  "secondPostalCode",
  "secondCity",
  "secondStreet",
  "secondBuilding",
  "registrationNumber",
  "make",
  "vehicleType",
  "model",
  "vin",
  "vehicleUse",
] as const;

type FileField = (typeof FILE_FIELDS)[number];

function isFileField(name: string): name is FileField {
  return (FILE_FIELDS as readonly string[]).includes(name);
}

function allowedOrigin(origin: string | undefined): string | null {
  if (!origin) {
    return null;
  }
  const extra = process.env.FRONTEND_ORIGIN;
  if (
    origin === "http://localhost:3000" ||
    origin === "http://127.0.0.1:3000" ||
    (extra !== undefined && origin === extra)
  ) {
    return origin;
  }
  return null;
}

function applyCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = allowedOrigin(req.headers.origin);
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const raw = await readBody(req);
  if (raw.trim().length === 0) {
    return {};
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new MembersError("Некорректный JSON", 400);
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 20_000) {
        reject(new MembersError("Слишком большой запрос", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function bearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

async function supabaseUser(token: string): Promise<AuthOwner | null> {
  const url = process.env.SUPABASE_URL;
  const apiKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !apiKey) {
    throw new CarUploadError("Задайте SUPABASE_URL и SUPABASE_ANON_KEY", 500);
  }
  const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/user`, {
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    return null;
  }
  const body = (await response.json()) as { id?: unknown; email?: unknown };
  if (typeof body.id !== "string") {
    return null;
  }
  return {
    id: body.id,
    email: typeof body.email === "string" ? body.email : null,
  };
}

type ParsedUpload = {
  files: Map<FileField, PhotoUpload>;
  carPhotos: PhotoUpload[];
  otherDocuments: PhotoUpload[];
  documents: PhotoUpload[];
  identityDocuments: PhotoUpload[];
  fields: Record<string, string>;
};

function parseUpload(req: IncomingMessage): Promise<ParsedUpload> {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return Promise.reject(new CarUploadError("Ожидается загрузка файлов", 415));
  }

  return new Promise((resolve, reject) => {
    const parser = Busboy({
      headers: req.headers,
      limits: {
        files: 24,
        fileSize: MAX_FILE_BYTES,
        fields: TEXT_FIELDS.length,
        fieldSize: 500,
      },
    });
    const files = new Map<FileField, { chunks: Buffer[]; truncated: boolean }>();
    const carPhotos: { chunks: Buffer[]; truncated: boolean }[] = [];
    const otherDocuments: { chunks: Buffer[]; truncated: boolean }[] = [];
    const documents: { chunks: Buffer[]; truncated: boolean }[] = [];
    const identityDocuments: { chunks: Buffer[]; truncated: boolean }[] = [];
    const fields: Record<string, string> = {};
    let failed: CarUploadError | null = null;
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error instanceof Error ? error : new Error("Не удалось прочитать форму"));
    };
    const succeed = (value: ParsedUpload) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };

    parser.on("file", (name, stream) => {
      const entry = { chunks: [] as Buffer[], truncated: false };
      if (name === "carPhotos") {
        if (carPhotos.length >= MAX_CAR_PHOTOS) {
          stream.resume();
          failed = new CarUploadError("Можно загрузить не больше 12 фото автомобиля", 400);
          return;
        }
        carPhotos.push(entry);
      } else if (name === "documents") {
        if (documents.length >= MAX_DOCUMENTS) {
          stream.resume();
          failed = new CarUploadError("Можно загрузить не больше 15 файлов", 400);
          return;
        }
        documents.push(entry);
      } else if (name === "identityDocuments") {
        if (identityDocuments.length >= MAX_IDENTITY_DOCUMENTS) {
          stream.resume();
          failed = new CarUploadError("Можно загрузить не больше двух фото паспорта или ID", 400);
          return;
        }
        identityDocuments.push(entry);
      } else if (name === "otherDocuments") {
        if (otherDocuments.length >= MAX_OTHER_DOCUMENTS) {
          stream.resume();
          failed = new CarUploadError("Можно приложить не больше 4 дополнительных документов", 400);
          return;
        }
        otherDocuments.push(entry);
      } else if (!isFileField(name) || files.has(name)) {
        stream.resume();
        failed = new CarUploadError("Некорректный набор файлов", 400);
        return;
      } else {
        files.set(name, entry);
      }
      stream.on("limit", () => {
        entry.truncated = true;
      });
      stream.on("data", (chunk: Buffer) => {
        entry.chunks.push(chunk);
      });
    });
    parser.on("field", (name, value) => {
      if (!(TEXT_FIELDS as readonly string[]).includes(name) || name in fields) {
        failed = new CarUploadError("Некорректный набор полей", 400);
        return;
      }
      fields[name] = value;
    });
    parser.on("filesLimit", () => {
      failed = new CarUploadError("Слишком много файлов", 400);
    });
    parser.on("error", (error: unknown) => {
      fail(error);
    });
    parser.on("close", () => {
      if (failed) {
        fail(failed);
        return;
      }
      for (const file of [...files.values(), ...carPhotos, ...otherDocuments, ...documents, ...identityDocuments]) {
        if (file.truncated) {
          fail(new CarUploadError("Каждое фото должно быть не больше 5 МБ", 413));
          return;
        }
      }
      const stored = new Map<FileField, PhotoUpload>();
      for (const [name, file] of files) {
        stored.set(name, { bytes: Buffer.concat(file.chunks) });
      }
      succeed({
        files: stored,
        carPhotos: carPhotos.map((file) => ({ bytes: Buffer.concat(file.chunks) })),
        otherDocuments: otherDocuments.map((file) => ({ bytes: Buffer.concat(file.chunks) })),
        documents: documents.map((file) => ({ bytes: Buffer.concat(file.chunks) })),
        identityDocuments: identityDocuments.map((file) => ({ bytes: Buffer.concat(file.chunks) })),
        fields,
      });
    });
    req.pipe(parser);
  });
}

type CarsRoute = { id?: string; reviews: boolean; recognize: boolean; classify: boolean };

function carsRoute(pathname: string): CarsRoute | null {
  if (pathname === "/api/cars") {
    return { reviews: false, recognize: false, classify: false };
  }
  if (pathname === "/api/cars/recognize") {
    return { reviews: false, recognize: true, classify: false };
  }
  if (pathname === "/api/cars/classify") {
    return { reviews: false, recognize: false, classify: true };
  }
  const match = /^\/api\/cars\/([^/]+)(\/reviews)?$/.exec(pathname);
  if (!match) {
    return null;
  }
  return {
    id: decodeURIComponent(match[1]),
    reviews: Boolean(match[2]),
    recognize: false,
    classify: false,
  };
}

function photoOf(files: Map<FileField, PhotoUpload>, name: FileField): PhotoUpload | undefined {
  return files.get(name);
}

function visionPhotos(files: PhotoUpload[]) {
  return files.map((file) => {
    const mediaType = photoMediaType(file.bytes);
    if (!mediaType) {
      throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    return { bytes: file.bytes, mediaType };
  });
}

function requirePhoto(photo: PhotoUpload | undefined, message: string): PhotoUpload {
  if (!photo || photo.bytes.length === 0) {
    throw new CarUploadError(message, 400);
  }
  if (!photoMediaType(photo.bytes)) {
    throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
  }
  return photo;
}

async function requireOwner(
  req: IncomingMessage,
  message = "Войдите, чтобы добавить автомобиль",
): Promise<AuthOwner> {
  const token = bearerToken(req);
  if (!token) {
    req.resume();
    throw new CarUploadError(message, 401);
  }
  const owner = await supabaseUser(token);
  if (!owner) {
    req.resume();
    throw new CarUploadError("Сессия недействительна", 401);
  }
  return owner;
}

async function handleGet(route: CarsRoute, res: ServerResponse): Promise<void> {
  if (!route.id) {
    sendJson(res, 200, { cars: await listPublicCars() });
    return;
  }
  if (route.reviews) {
    const reviews = await listPublicReviews(route.id);
    if (!reviews) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    sendJson(res, 200, { reviews });
    return;
  }
  const car = await getPublicCar(route.id);
  if (!car) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  sendJson(res, 200, car);
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  applyCors(req, res);
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;
  if (pathname === "/api/workspaces") {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "GET") {
      req.resume();
      sendJson(res, 405, { error: "Метод не поддерживается" });
      return;
    }
    const viewer = await requireOwner(req, "Войдите, чтобы открыть личный офис");
    sendJson(res, 200, await listWorkspaceViews(viewer));
    return;
  }
  const memberOne = /^\/api\/profiles\/([^/]+)\/members\/([^/]+)$/.exec(pathname);
  if (memberOne) {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const profileId = decodeURIComponent(memberOne[1]);
    const memberId = decodeURIComponent(memberOne[2]);
    const actor = await requireOwner(req, "Войдите, чтобы открыть личный офис");
    if (req.method === "PATCH") {
      sendJson(res, 200, await updateProfileMember(profileId, memberId, await readJson(req), actor.id));
      return;
    }
    if (req.method === "DELETE") {
      req.resume();
      await deleteProfileMember(profileId, memberId, actor.id);
      sendJson(res, 200, { ok: true });
      return;
    }
    req.resume();
    sendJson(res, 405, { error: "Метод не поддерживается" });
    return;
  }
  const membersMatch = /^\/api\/profiles\/([^/]+)\/members$/.exec(pathname);
  if (membersMatch) {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const profileId = decodeURIComponent(membersMatch[1]);
    const actor = await requireOwner(req, "Войдите, чтобы открыть личный офис");
    if (req.method === "GET") {
      req.resume();
      sendJson(res, 200, await getProfileMembers(profileId, actor.id));
      return;
    }
    if (req.method === "POST") {
      sendJson(res, 201, await inviteProfileMember(profileId, await readJson(req), actor.id));
      return;
    }
    req.resume();
    sendJson(res, 405, { error: "Метод не поддерживается" });
    return;
  }
  if (pathname === "/api/reviews" || pathname.startsWith("/api/reviews/")) {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    await dispatchReviews(req, res, pathname);
    return;
  }
  if (pathname === "/api/register/vat" || pathname === "/api/register") {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "POST") {
      req.resume();
      sendJson(res, 405, { error: "Метод не поддерживается" });
      return;
    }
    if (pathname === "/api/register/vat") {
      const body = await readJson(req);
      const nip = typeof body === "object" && body !== null && "nip" in body ? body.nip : "";
      sendJson(res, 200, await previewVat(typeof nip === "string" ? nip : ""));
      return;
    }
    const owner = await requireOwner(req, "Войдите, чтобы завершить регистрацию");
    sendJson(res, 201, await registerSignedUpUser(owner, await readJson(req)));
    return;
  }
  if (pathname === "/api/profile" || pathname.startsWith("/api/profile/")) {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const token = bearerToken(req) ?? "";
    const owner = await requireOwner(req, "Войдите, чтобы открыть кабинет");
    await dispatchProfile(req, res, pathname, owner, token);
    return;
  }
  const route = carsRoute(pathname);
  if (!route) {
    req.resume();
    sendJson(res, 404, { error: "Не найдено" });
    return;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method === "GET") {
    if (route.recognize || route.classify) {
      req.resume();
      sendJson(res, 405, { error: "Метод не поддерживается" });
      return;
    }
    await handleGet(route, res);
    return;
  }
  if (req.method !== "POST" || route.id) {
    req.resume();
    sendJson(res, 405, { error: "Метод не поддерживается" });
    return;
  }
  const announced = Number(req.headers["content-length"] ?? "0");
  if (Number.isFinite(announced) && announced > MAX_REQUEST_BYTES) {
    req.resume();
    sendJson(res, 413, { error: "Слишком большой запрос" });
    return;
  }

  const owner = await requireOwner(req);
  const accessToken = bearerToken(req) ?? "";
  const upload = await parseUpload(req);
  if (upload.fields.rodoAccepted !== "true") {
    throw new CarUploadError("Нужно согласие на хранение данных по RODO", 400);
  }
  if (route.classify) {
    if (upload.documents.length === 0) {
      throw new CarUploadError("Добавьте фотографии", 400);
    }
    const screen = await screenUploads(visionPhotos(upload.documents), ADD_CAR_CLASSES);
    sendJson(res, 200, {
      kinds: screen.files.map((file) => (file.documentClass === "car_photo" ? "car" : "registration")),
      classes: screen.files.map((file) => file.documentClass),
      labels: screen.files.map((file) => file.label),
      sideMessage: screen.sideMessage,
    });
    return;
  }
  const front = requirePhoto(
    photoOf(upload.files, "registrationFront") ??
      photoOf(upload.files, "registrationCertificate"),
    "Нужно фото лицевой стороны техпаспорта",
  );
  const back = requirePhoto(
    photoOf(upload.files, "registrationBack"),
    "Нужно фото оборотной стороны техпаспорта",
  );
  if (route.recognize) {
    const frontType = photoMediaType(front.bytes);
    const backType = photoMediaType(back.bytes);
    if (!frontType || !backType) {
      throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
    }
    await assertCarAllowed(owner.id, upload.fields.profileId ?? "", null);
    await screenUploads(
      [
        { bytes: front.bytes, mediaType: frontType },
        { bytes: back.bytes, mediaType: backType },
      ],
      ADD_CAR_CLASSES.filter((item) => item !== "car_photo"),
    );
    if (upload.carPhotos.length === 0) {
      throw new CarUploadError("Нужно хотя бы одно фото автомобиля с номером", 400);
    }
    await screenUploads(visionPhotos(upload.carPhotos), CAR_PHOTO_CLASSES);
    if (upload.otherDocuments.length > 0) {
      await screenUploads(visionPhotos(upload.otherDocuments), ADD_CAR_CLASSES);
    }
    const registration = await recognizePolishRegistration(
      { bytes: front.bytes, mediaType: frontType },
      { bytes: back.bytes, mediaType: backType },
    );
    const extras = await recognizeExtraDocuments(visionPhotos(upload.otherDocuments));
    assertSameVehicle([registration, ...extras]);
    await assertCarAllowed(owner.id, upload.fields.profileId ?? "", registration.ownerName);
    await assertCarPhotoPlates(registration.registrationNumber, visionPhotos(upload.carPhotos));
    sendJson(res, 200, registration);
    return;
  }
  if (upload.fields.confirmed !== "true") {
    throw new CarUploadError("Сначала проверьте и подтвердите данные техпаспорта", 400);
  }
  if (upload.carPhotos.length === 0) {
    throw new CarUploadError("Добавьте хотя бы одно фото автомобиля", 400);
  }
  const registration = confirmedFromFields(upload.fields);
  const frontType = photoMediaType(front.bytes);
  const backType = photoMediaType(back.bytes);
  if (!frontType || !backType) {
    throw new CarUploadError("Нужны фотографии JPEG, PNG или WebP", 400);
  }
  await screenUploads(
    [
      { bytes: front.bytes, mediaType: frontType },
      { bytes: back.bytes, mediaType: backType },
    ],
    ADD_CAR_CLASSES.filter((item) => item !== "car_photo"),
  );
  await screenUploads(visionPhotos(upload.carPhotos), CAR_PHOTO_CLASSES);
  if (upload.otherDocuments.length > 0) {
    await screenUploads(visionPhotos(upload.otherDocuments), ADD_CAR_CLASSES);
  }
  const extras = await recognizeExtraDocuments(visionPhotos(upload.otherDocuments));
  assertSameVehicle([
    { vin: registration.vin, registrationNumber: registration.registrationNumber ?? "" },
    ...extras,
  ]);
  const passportPhotoUrl = await assertCarAllowed(owner.id, upload.fields.profileId ?? "", registration.ownerName);
  await assertCarPhotoPlates(
    registration.registrationNumber ?? "",
    visionPhotos(upload.carPhotos),
  );
  const car = await createCarFromUpload(
    owner,
    {
      registrationFront: front,
      registrationBack: back,
      passportPhotoUrl,
      carPhotos: upload.carPhotos,
      rodoAccepted: true,
      registration,
    },
    accessToken,
  );
  sendJson(res, 201, car);
}

export function startCarsApi() {
  if (!Number.isInteger(PORT) || PORT <= 0) {
    throw new Error("PORT is invalid");
  }
  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (
        error instanceof CarUploadError ||
        error instanceof RegistrationError ||
        error instanceof ProfileError ||
        error instanceof VerificationError ||
        error instanceof ReviewError ||
        error instanceof WorkspaceError ||
        error instanceof MembersError ||
        error instanceof RegisterError
      ) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : "car upload failed";
      console.error(message);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Не удалось сохранить автомобиль" });
      } else {
        res.end();
      }
    });
  });
  server.headersTimeout = 60_000;
  server.requestTimeout = 1_800_000;
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`cars api http://127.0.0.1:${PORT}`);
  });
  return server;
}

if (require.main === module) {
  startCarsApi();
}
