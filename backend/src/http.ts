import { createServer, type IncomingMessage, type ServerResponse } from "http";
import Busboy from "busboy";
import {
  CarUploadError,
  createCarFromUpload,
  type AuthOwner,
  type PhotoUpload,
} from "./cars-http";

const PORT = Number(process.env.PORT ?? "4000");
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const FILE_FIELDS = ["registrationCertificate", "ownerPassport", "carPhoto"] as const;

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
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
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

function parseUpload(req: IncomingMessage): Promise<{
  registrationCertificate: PhotoUpload;
  ownerPassport: PhotoUpload;
  carPhoto?: PhotoUpload;
  rodoAccepted: boolean;
}> {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return Promise.reject(new CarUploadError("Ожидается загрузка файлов", 415));
  }

  return new Promise((resolve, reject) => {
    const parser = Busboy({
      headers: req.headers,
      limits: {
        files: FILE_FIELDS.length,
        fileSize: MAX_FILE_BYTES,
        fields: 8,
        fieldSize: 200,
      },
    });
    const files = new Map<FileField, { chunks: Buffer[]; truncated: boolean }>();
    let rodoAccepted = false;
    let failed: CarUploadError | null = null;
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error instanceof Error ? error : new Error("Не удалось прочитать форму"));
    };
    const succeed = (value: {
      registrationCertificate: PhotoUpload;
      ownerPassport: PhotoUpload;
      carPhoto?: PhotoUpload;
      rodoAccepted: boolean;
    }) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };

    parser.on("file", (name, stream) => {
      if (!isFileField(name) || files.has(name)) {
        stream.resume();
        failed = new CarUploadError("Некорректный набор файлов", 400);
        return;
      }
      const entry = { chunks: [] as Buffer[], truncated: false };
      files.set(name, entry);
      stream.on("limit", () => {
        entry.truncated = true;
      });
      stream.on("data", (chunk: Buffer) => {
        entry.chunks.push(chunk);
      });
    });
    parser.on("field", (name, value) => {
      if (name === "rodoAccepted") {
        rodoAccepted = value === "true";
      }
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
      for (const file of files.values()) {
        if (file.truncated) {
          fail(new CarUploadError("Каждое фото должно быть не больше 5 МБ", 413));
          return;
        }
      }
      const registration = files.get("registrationCertificate");
      const passport = files.get("ownerPassport");
      if (!registration || !passport) {
        fail(new CarUploadError("Нужны фото техпаспорта и паспорта владельца", 400));
        return;
      }
      const car = files.get("carPhoto");
      succeed({
        registrationCertificate: { bytes: Buffer.concat(registration.chunks) },
        ownerPassport: { bytes: Buffer.concat(passport.chunks) },
        ...(car ? { carPhoto: { bytes: Buffer.concat(car.chunks) } } : {}),
        rodoAccepted,
      });
    });
    req.pipe(parser);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  applyCors(req, res);
  const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  if (pathname !== "/api/cars") {
    req.resume();
    sendJson(res, 404, { error: "Не найдено" });
    return;
  }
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
  const announced = Number(req.headers["content-length"] ?? "0");
  if (Number.isFinite(announced) && announced > MAX_REQUEST_BYTES) {
    req.resume();
    sendJson(res, 413, { error: "Слишком большой запрос" });
    return;
  }

  const token = bearerToken(req);
  if (!token) {
    req.resume();
    sendJson(res, 401, { error: "Войдите, чтобы добавить автомобиль" });
    return;
  }
  const owner = await supabaseUser(token);
  if (!owner) {
    req.resume();
    sendJson(res, 401, { error: "Сессия недействительна" });
    return;
  }
  const upload = await parseUpload(req);
  const car = await createCarFromUpload(owner, upload);
  sendJson(res, 201, car);
}

export function startCarsApi() {
  if (!Number.isInteger(PORT) || PORT <= 0) {
    throw new Error("PORT is invalid");
  }
  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (error instanceof CarUploadError) {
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
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`cars api http://127.0.0.1:${PORT}`);
  });
  return server;
}

if (require.main === module) {
  startCarsApi();
}
