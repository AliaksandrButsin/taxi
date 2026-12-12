import { randomUUID } from "node:crypto";
import { decodePesel, normalizeNip } from "@/lib/pesel";
import type { Viewer } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { PortalError } from "@/lib/server/errors";
import { filesFrom, imageBytes, listCarImages, mediaTypeOf, saveCarImage } from "@/lib/server/images";
import { editCarPhoto } from "@/lib/server/xai";

export { PortalError };

const OWNER_PERMISSIONS = [
  "profile.read",
  "profile.update",
  "members.invite",
  "members.manage",
  "documents.upload",
  "documents.review",
  "cars.view",
  "cars.manage",
  "finance.read",
];

const ROLE_DEFAULTS: Record<string, readonly string[]> = {
  DISPATCHER: ["profile.read", "cars.view", "cars.manage", "documents.upload"],
  ACCOUNTANT: ["profile.read", "finance.read", "documents.upload"],
  MECHANIC: ["profile.read", "cars.view", "cars.manage"],
};

const AVAILABLE_ROLES = ["DRIVER", "LESSOR", "TAXI_PARTNER", "CAR_SERVICE", "CAR_WASH", "INSURER"] as const;
const ROLE_STATUSES = ["ACTIVE", "SUSPENDED", "MODERATION"] as const;
const CAR_CLASSES = ["эконом", "регуляр", "первый"] as const;

const PHOTO_SLOTS = [
  "frontLeft",
  "frontRight",
  "rearLeft",
  "rearRight",
  "dashboard",
  "rearSeats",
  "front",
  "side",
  "rear",
  "interior",
] as const;

type UserRow = {
  id: string;
  email: string | null;
  kind: string;
  fullName: string | null;
  pesel: string | null;
  nip: string | null;
  companyName: string | null;
  birthDate: string | null;
  sex: string | null;
  vatName: string | null;
  vatStatus: string | null;
  vatAddress: string | null;
  vatWorkingAddress: string | null;
  vatRegistrationDate: string | null;
  vatRegon: string | null;
  vatFetched: boolean;
  registered: boolean;
};

type ProfileRow = {
  id: string;
  type: string;
  ownerUserId: string;
  name: string;
  verificationStatus: string;
  verificationComment: string;
  isAnonymous: boolean;
};

type CarRow = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  registrationNumber: string | null;
  vehicleType: string | null;
  pesel: string | null;
  ownerPostalCode: string | null;
  ownerCity: string | null;
  ownerStreet: string | null;
  ownerBuilding: string | null;
  secondOwnerName: string | null;
  secondOwnerPesel: string | null;
  secondOwnerPostalCode: string | null;
  secondOwnerCity: string | null;
  secondOwnerStreet: string | null;
  secondOwnerBuilding: string | null;
  twoOwners: boolean;
  vehicleUse: string | null;
  carClass: string | null;
  qrId: string | null;
  certificate: string | null;
  photoFront: string | null;
  photoSide: string | null;
  photoRear: string | null;
  photoInterior: string | null;
  photoFrontLeft: string | null;
  photoFrontRight: string | null;
  photoRearLeft: string | null;
  photoRearRight: string | null;
  photoDashboard: string | null;
  photoRearSeats: string | null;
  photoPassenger: string | null;
  coverUrl: string | null;
  reviewCount?: number;
};

const CAR_SELECT = `
  c.id, c."ownerId" as "ownerId", c.make, c.model, c.year, c.vin, c."ownerName" as "ownerName",
  c."registrationNumber" as "registrationNumber", c."vehicleType" as "vehicleType", c.pesel,
  c."ownerPostalCode" as "ownerPostalCode", c."ownerCity" as "ownerCity",
  c."ownerStreet" as "ownerStreet", c."ownerBuilding" as "ownerBuilding",
  c."secondOwnerName" as "secondOwnerName", c."secondOwnerPesel" as "secondOwnerPesel",
  c."secondOwnerPostalCode" as "secondOwnerPostalCode", c."secondOwnerCity" as "secondOwnerCity",
  c."secondOwnerStreet" as "secondOwnerStreet", c."secondOwnerBuilding" as "secondOwnerBuilding",
  c."twoOwners" as "twoOwners", c."vehicleUse" as "vehicleUse", c."carClass"::text as "carClass",
  c."qrId" as "qrId", c."photoFront" as "photoFront", c."photoSide" as "photoSide",
  c."photoRear" as "photoRear", c."photoInterior" as "photoInterior",
  c."photoFrontLeft" as "photoFrontLeft", c."photoFrontRight" as "photoFrontRight",
  c."photoRearLeft" as "photoRearLeft", c."photoRearRight" as "photoRearRight",
  c."photoDashboard" as "photoDashboard", c."photoRearSeats" as "photoRearSeats",
  c."photoPassenger" as "photoPassenger",
  coalesce(c."photoPassenger", c."photoFront", c."photoSide") as "coverUrl",
  coalesce((
    select 'Осмотр пройден, класс ' || i."assignedClass"::text || '. ' || i."stationAddress"
    from "Inspection" i where i."carId" = c.id order by i."inspectedAt" desc limit 1
  ), 'Ожидает осмотр') as certificate
`;

function text(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return "";
}

function profileIdFor(userId: string): string {
  return `prf_${userId.replace(/-/g, "")}`;
}

function names(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

function permissionList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value !== "string" || value === "") {
    return [];
  }
  if (value.startsWith("[")) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === "string");
      }
    } catch {
      return [];
    }
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    return value
      .slice(1, -1)
      .split(",")
      .map((item) => item.trim().replace(/^"|"$/g, ""))
      .filter(Boolean);
  }
  return [];
}

function carClass(value: string | null): "эконом" | "регуляр" | "первый" | null {
  return CAR_CLASSES.find((item) => item === value) ?? null;
}

function emptyPhotos(): Record<(typeof PHOTO_SLOTS)[number], string | null> {
  return Object.fromEntries(PHOTO_SLOTS.map((slot) => [slot, null])) as Record<
    (typeof PHOTO_SLOTS)[number],
    string | null
  >;
}

function photoMap(row: CarRow): Record<(typeof PHOTO_SLOTS)[number], string | null> {
  const photos = emptyPhotos();
  photos.frontLeft = row.photoFrontLeft;
  photos.frontRight = row.photoFrontRight;
  photos.rearLeft = row.photoRearLeft;
  photos.rearRight = row.photoRearRight;
  photos.dashboard = row.photoDashboard;
  photos.rearSeats = row.photoRearSeats;
  photos.front = row.photoFront;
  photos.side = row.photoSide;
  photos.rear = row.photoRear;
  photos.interior = row.photoInterior;
  return photos;
}

function ownerCar(
  row: CarRow,
  reviews: Array<{ id: string; rating: number; text: string; reviewer: string; createdAt: string }>,
  images: Array<{ id: string; kind: string; label: string }> = [],
) {
  const photos = photoMap(row);
  return {
    id: row.id,
    make: row.make,
    model: row.model,
    year: String(row.year),
    vin: row.vin,
    ownerName: row.ownerName,
    registrationNumber: row.registrationNumber ?? "",
    vehicleType: row.vehicleType ?? "",
    pesel: row.pesel ?? "",
    postalCode: row.ownerPostalCode ?? "",
    city: row.ownerCity ?? "",
    street: row.ownerStreet ?? "",
    building: row.ownerBuilding ?? "",
    secondOwnerName: row.secondOwnerName ?? "",
    secondPesel: row.secondOwnerPesel ?? "",
    secondPostalCode: row.secondOwnerPostalCode ?? "",
    secondCity: row.secondOwnerCity ?? "",
    secondStreet: row.secondOwnerStreet ?? "",
    secondBuilding: row.secondOwnerBuilding ?? "",
    twoOwners: Boolean(row.twoOwners),
    vehicleUse: row.vehicleUse ?? "",
    carClass: carClass(row.carClass),
    certificate: row.certificate || "Ожидает осмотр",
    qrId: row.qrId || row.registrationNumber,
    promotion: "",
    photos: PHOTO_SLOTS.filter((slot) => Boolean(photos[slot])),
    photoUrls: photos,
    sourcePhotos: images
      .filter((image) => image.kind === "source")
      .map((image) => ({ id: image.id, url: `/api/photos/${image.id}` })),
    catalogPhotos: images
      .filter((image) => image.kind === "catalog")
      .map((image) => ({ angle: image.label || "спереди", url: `/api/photos/${image.id}` })),
    minimalPhotos: images
      .filter((image) => image.kind === "minimal")
      .map((image) => ({ id: image.id, url: `/api/photos/${image.id}`, label: image.label || "Минимум" })),
    studioPhotos: images
      .filter((image) => image.kind === "studio")
      .map((image) => ({ id: image.id, url: `/api/photos/${image.id}`, label: image.label || "Студия" })),
    reviews: reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      text: review.text,
      reviewer: review.reviewer,
      createdAt: review.createdAt,
    })),
  };
}

function publicPhoto(url: string | null): string | null {
  if (!url || url.startsWith("/api/photos/")) {
    return null;
  }
  return url;
}

function catalogRow(row: CarRow, reviewCount: number) {
  return {
    id: row.id,
    make: row.make,
    model: row.model,
    year: row.year,
    vin: row.vin,
    ownerName: row.ownerName,
    carClass: carClass(row.carClass),
    certificate: row.certificate || "Ожидает осмотр",
    qrId: row.qrId || row.registrationNumber,
    registrationNumber: row.registrationNumber,
    reviewCount,
    vehicleUse: row.vehicleUse,
    vehicleType: row.vehicleType,
    coverUrl: publicPhoto(row.coverUrl),
  };
}

async function reviewsFor(carId: string) {
  return sql<{ id: string; carId: string; qrId: string; rating: number; text: string; reviewer: string; createdAt: string }>(
    `select id, "carId" as "carId", "qrId" as "qrId", rating, text, reviewer, "createdAt"::text as "createdAt"
     from "Review" where "carId" = $1 order by "createdAt" desc`,
    [carId],
  );
}

const USER_SELECT = `
  id, email, kind::text as kind, "fullName" as "fullName", pesel, nip, "companyName" as "companyName",
  "birthDate" as "birthDate", sex, "vatName" as "vatName", "vatStatus" as "vatStatus",
  "vatAddress" as "vatAddress", "vatWorkingAddress" as "vatWorkingAddress",
  "vatRegistrationDate" as "vatRegistrationDate", "vatRegon" as "vatRegon",
  ("vatFetchedAt" is not null) as "vatFetched"
`;

const PROFILE_SELECT = `
  id, type::text as type, "ownerUserId" as "ownerUserId", name,
  "verificationStatus"::text as "verificationStatus",
  coalesce("verificationComment", '') as "verificationComment",
  "isAnonymous" as "isAnonymous"
`;

export async function ensureAccount(viewer: Viewer): Promise<{ user: UserRow; profile: ProfileRow }> {
  const emailName = viewer.email?.split("@")[0] || "Мой профиль";
  await sql(
    `insert into "User" (id, kind, email, "fullName")
     values ($1, 'individual', $2, $3)
     on conflict (id) do update set email = coalesce("User".email, excluded.email)`,
    [viewer.id, viewer.email, emailName],
  );
  const existing = await sql<ProfileRow>(
    `select ${PROFILE_SELECT} from "Profile" where "ownerUserId" = $1
     order by case when type = 'INDIVIDUAL' then 0 else 1 end, "createdAt" asc
     limit 1`,
    [viewer.id],
  );
  let profile = existing[0];
  if (!profile) {
    const profileId = profileIdFor(viewer.id);
    await sql(
      `insert into "Profile" (id, type, "ownerUserId", name)
       values ($1, 'INDIVIDUAL', $2, $3)
       on conflict (id) do nothing`,
      [profileId, viewer.id, emailName],
    );
    const created = await sql<ProfileRow>(`select ${PROFILE_SELECT} from "Profile" where id = $1`, [profileId]);
    profile = created[0];
  }
  if (!profile) {
    throw new PortalError("Не удалось открыть профиль", 500);
  }
  await sql(
    `insert into "ProfileMember" (id, "profileId", "userId", "memberRole", permissions)
     values ($1, $2, $3, 'OWNER', $4)
     on conflict ("profileId", "userId") do nothing`,
    [randomUUID(), profile.id, viewer.id, OWNER_PERMISSIONS],
  );
  const users = await sql<Omit<UserRow, "registered">>(`select ${USER_SELECT} from "User" where id = $1`, [viewer.id]);
  const user = users[0];
  if (!user) {
    throw new PortalError("Не удалось открыть профиль", 500);
  }
  return {
    user: {
      ...user,
      registered: Boolean(user.pesel || user.nip || user.companyName || user.birthDate || profile.isAnonymous),
    },
    profile,
  };
}

export async function listWorkspaces(viewer: Viewer) {
  const { user } = await ensureAccount(viewer);
  const profiles = await sql<ProfileRow>(
    `select ${PROFILE_SELECT} from "Profile" p
     where p."ownerUserId" = $1
        or exists (select 1 from "ProfileMember" m where m."profileId" = p.id and m."userId" = $1)
     order by p."createdAt" asc`,
    [viewer.id],
  );
  const workspaces = [];
  for (const profile of profiles) {
    const members = await sql<{ memberRole: string; permissions: unknown }>(
      `select "memberRole"::text as "memberRole", permissions from "ProfileMember"
       where "profileId" = $1 and "userId" = $2`,
      [profile.id, viewer.id],
    );
    const memberRole = members[0]?.memberRole ?? "OWNER";
    const permissions = permissionList(members[0]?.permissions);
    let roles: Array<{ code: (typeof AVAILABLE_ROLES)[number]; status: (typeof ROLE_STATUSES)[number] }> = [];
    try {
      const links = await sql<{ code: string; status: string }>(
        `select r.code::text as code, pr.status::text as status
         from "ProfileRole" pr join "Role" r on r.id = pr."roleId"
         where pr."profileId" = $1`,
        [profile.id],
      );
      roles = links.flatMap((link) => {
        const code = AVAILABLE_ROLES.find((item) => item === link.code);
        const status = ROLE_STATUSES.find((item) => item === link.status);
        return code && status ? [{ code, status }] : [];
      });
    } catch {
      roles = [];
    }
    workspaces.push({
      id: profile.id,
      profile: {
        id: profile.id,
        type: profile.type === "LEGAL_ENTITY" ? "LEGAL_ENTITY" : "INDIVIDUAL",
        name: profile.name,
      },
      memberRole: memberRole === "DISPATCHER" || memberRole === "ACCOUNTANT" || memberRole === "MECHANIC" ? memberRole : "OWNER",
      roles,
      activeRoles: roles.filter((role) => role.status === "ACTIVE").map((role) => role.code),
      availableRoles: AVAILABLE_ROLES,
      permissions: permissions.length > 0 ? permissions : OWNER_PERMISSIONS,
    });
  }
  return { userId: user.id, workspaces };
}

function emptyProfile(viewer: Viewer) {
  const email = viewer.email ?? "";
  const name = email.split("@")[0] || "";
  return {
    id: viewer.id,
    email,
    kind: "individual" as const,
    fullName: name,
    firstName: name,
    lastName: "",
    pesel: "",
    birthDate: "",
    sex: "",
    peselInfo: null,
    nip: "",
    companyName: "",
    vat: null,
    cars: [],
  };
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error ? String(error.code) : "error";
}

export async function readProfile(viewer: Viewer) {
  let user;
  try {
    user = (await ensureAccount(viewer)).user;
  } catch (error) {
    if (error instanceof PortalError) {
      throw error;
    }
    console.error(`profile: skipped (${errorCode(error)})`);
    return emptyProfile(viewer);
  }
  let cars: CarRow[] = [];
  try {
    cars = await sql<CarRow>(
      `select ${CAR_SELECT} from "Car" c where c."ownerId" = $1 order by c."createdAt" desc`,
      [viewer.id],
    );
  } catch (error) {
    console.error(`profile cars: skipped (${errorCode(error)})`);
  }
  const person = names(user.fullName ?? "");
  const decoded = user.pesel ? decodePesel(user.pesel) : null;
  return {
    id: user.id,
    email: user.email,
    kind: user.kind === "legal_entity" ? "legal_entity" : "individual",
    fullName: user.fullName ?? "",
    firstName: person.firstName,
    lastName: person.lastName,
    pesel: user.pesel ?? "",
    birthDate: user.birthDate || (decoded && decoded.ok ? decoded.birthDate : ""),
    sex: user.sex || (decoded && decoded.ok ? decoded.sex : ""),
    peselInfo: decoded && decoded.ok ? { birthDate: decoded.birthDate, sex: decoded.sex } : null,
    nip: user.nip ?? "",
    companyName: user.companyName ?? "",
    vat: user.vatFetched
      ? {
          name: user.vatName ?? "",
          status: user.vatStatus ?? "",
          address: user.vatAddress ?? "",
          workingAddress: user.vatWorkingAddress ?? "",
          registrationDate: user.vatRegistrationDate ?? "",
          regon: user.vatRegon ?? "",
        }
      : null,
    cars: await Promise.all(
      cars.map(async (car) => {
        const reviews = await reviewsFor(car.id).catch(() => []);
        const images = await listCarImages(car.id).catch(() => []);
        return ownerCar(car, reviews, images);
      }),
    ),
  };
}

export async function readVerification(viewer: Viewer, profileId: string) {
  const { profile } = await ensureAccount(viewer);
  const rows = profile.id === profileId
    ? [profile]
    : await sql<ProfileRow>(`select ${PROFILE_SELECT} from "Profile" where id = $1 and "ownerUserId" = $2`, [
        profileId,
        viewer.id,
      ]);
  const found = rows[0];
  if (!found) {
    throw new PortalError("Профиль не найден", 404);
  }
  return {
    profileId: found.id,
    profileType: found.type === "LEGAL_ENTITY" ? "LEGAL_ENTITY" : "INDIVIDUAL",
    status: found.verificationStatus,
    comment: found.verificationComment,
    facts: [],
  };
}

function warsawDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export async function previewVat(rawNip: string) {
  const nip = normalizeNip(rawNip);
  if (!nip) {
    throw new PortalError("NIP некорректный", 400);
  }
  let response: Response;
  try {
    response = await fetch(`https://wykazpodatnikowvat.mf.gov.pl/api/search/nip/${nip}?date=${warsawDate()}`, {
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PortalError("Белый список VAT не ответил", 502);
  }
  if (!response.ok) {
    throw new PortalError("Белый список VAT не ответил", 502);
  }
  const payload = (await response.json().catch(() => null)) as {
    result?: { subject?: Record<string, unknown> };
  } | null;
  const subject = payload?.result?.subject;
  const name = typeof subject?.name === "string" ? subject.name.trim() : "";
  if (!name) {
    return { found: false as const, nip };
  }
  return {
    found: true as const,
    nip,
    name,
    status: typeof subject?.statusVat === "string" ? subject.statusVat : "",
    address: typeof subject?.residenceAddress === "string" ? subject.residenceAddress.trim() : "",
    workingAddress: typeof subject?.workingAddress === "string" ? subject.workingAddress.trim() : "",
    registrationDate: typeof subject?.registrationLegalDate === "string" ? subject.registrationLegalDate.trim() : "",
    regon: typeof subject?.regon === "string" ? subject.regon : "",
  };
}

export async function completeRegistration(viewer: Viewer, body: Record<string, unknown>) {
  const personType = body.personType === "LEGAL_ENTITY" ? "LEGAL_ENTITY" : body.personType === "INDIVIDUAL" ? "INDIVIDUAL" : "";
  if (!personType) {
    throw new PortalError("Выберите тип лица", 400);
  }
  const { user, profile } = await ensureAccount(viewer);
  if (user.registered) {
    throw new PortalError("Профиль уже создан", 409);
  }
  let nip = "";
  let companyName = "";
  let fullName = user.fullName ?? "";
  let pesel = "";
  let birthDate = "";
  let sex = "";
  let isAnonymous = false;
  let hasPesel = false;
  if (personType === "LEGAL_ENTITY") {
    if (body.confirmed !== true) {
      throw new PortalError("Подтвердите данные компании", 400);
    }
    const preview = await previewVat(text(body.nip));
    if (!preview.found) {
      throw new PortalError("В белом списке VAT не найден", 400);
    }
    nip = preview.nip;
    companyName = preview.name;
    fullName = preview.name;
    await sql(
      `update "User" set kind = 'legal_entity', "fullName" = $2, nip = $3, "companyName" = $4,
        "vatName" = $4, "vatStatus" = $5, "vatAddress" = $6, "vatWorkingAddress" = $7,
        "vatRegistrationDate" = $8, "vatRegon" = $9, "vatFetchedAt" = now()
       where id = $1`,
      [
        viewer.id,
        fullName,
        nip,
        companyName,
        preview.status,
        preview.address,
        preview.workingAddress,
        preview.registrationDate,
        preview.regon,
      ],
    );
  } else {
    const rawPesel = text(body.pesel);
    if (body.noPesel === true) {
      if (rawPesel) {
        throw new PortalError("Уберите PESEL или снимите галочку «Нет PESEL»", 400);
      }
      isAnonymous = true;
      fullName = fullName || viewer.email || "Частное лицо";
    } else {
      const decoded = decodePesel(rawPesel);
      if (!decoded.ok) {
        throw new PortalError("PESEL некорректный", 400);
      }
      pesel = rawPesel.replace(/\D/g, "");
      birthDate = decoded.birthDate;
      sex = decoded.sex;
      hasPesel = true;
      fullName = fullName || viewer.email || "Частное лицо";
    }
    await sql(
      `update "User" set kind = 'individual', "fullName" = $2, pesel = $3, "birthDate" = $4, sex = $5 where id = $1`,
      [viewer.id, fullName, pesel || null, birthDate || null, sex || null],
    );
  }
  await sql(
    `update "Profile" set type = $2, name = $3, "isAnonymous" = $4, "hasPesel" = $5 where id = $1`,
    [profile.id, personType, fullName, isAnonymous, hasPesel],
  );
  return {
    userId: viewer.id,
    profileId: profile.id,
    profileType: personType,
    name: fullName,
    isAnonymous,
    hasPesel,
    birthDate: birthDate || null,
    sex: sex === "мужской" || sex === "женский" ? sex : null,
    nip: nip || null,
    companyName: companyName || null,
  };
}

export async function listCatalogCarsFromDb() {
  const rows = await sql<CarRow & { reviewCount: number }>(
    `select ${CAR_SELECT}, (select count(*)::int from "Review" r where r."carId" = c.id) as "reviewCount"
     from "Car" c order by c."createdAt" desc`,
  );
  return rows.map((row) => catalogRow(row, Number(row.reviewCount ?? 0)));
}

export async function catalogCar(id: string) {
  const rows = await sql<CarRow>(`select ${CAR_SELECT} from "Car" c where c.id = $1`, [id]);
  const row = rows[0];
  if (!row) {
    return null;
  }
  const reviews = await reviewsFor(id);
  return {
    ...catalogRow(row, reviews.length),
    photos: publicPhoto(row.coverUrl) ? [{ angle: "спереди", url: publicPhoto(row.coverUrl) as string }] : [],
    reviews: reviews.map((review) => ({
      id: review.id,
      carId: review.carId,
      qrId: review.qrId,
      rating: review.rating,
      text: review.text,
      reviewer: review.reviewer,
    })),
  };
}

export async function createOwnedCar(viewer: Viewer, form: FormData) {
  if (form.get("rodoAccepted") !== "true") {
    throw new PortalError("Нужно согласие на хранение данных по RODO", 400);
  }
  const make = text(form.get("make"));
  const model = text(form.get("model"));
  const year = Number(text(form.get("year")));
  if (!make || !model || !Number.isInteger(year) || year < 1900) {
    throw new PortalError("Заполните марку, модель и год", 400);
  }
  const { profile } = await ensureAccount(viewer);
  const id = randomUUID();
  const plate = text(form.get("registrationNumber")).toUpperCase() || null;
  const ownerName = text(form.get("ownerName"));
  const vin = text(form.get("vin"));
  try {
    await sql(
      `insert into "Car" (
         id, "ownerId", "ownerProfileId", make, model, year, vin, "ownerName", "registrationNumber",
         "vehicleType", "vehicleUse", "registrationCertificatePhoto", "ownerPassportPhoto", "qrId"
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'','',$12)`,
      [
        id,
        viewer.id,
        profile.id,
        make,
        model,
        year,
        vin,
        ownerName,
        plate,
        text(form.get("vehicleType")) || null,
        text(form.get("vehicleUse")) || null,
        plate,
      ],
    );
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
    if (code === "23505" || /unique|duplicate/i.test(String(error))) {
      throw new PortalError("Автомобиль с таким регистрационным номером уже есть", 409);
    }
    throw error;
  }
  let photoWarning: string | undefined;
  try {
    await storeUpload(id, form);
  } catch (error) {
    photoWarning = error instanceof PortalError ? error.message : "Автомобиль сохранён, но фото не удалось сохранить.";
  }
  return {
    id,
    ownerId: viewer.id,
    make,
    model,
    year,
    vin,
    ownerName,
    registrationCertificatePhoto: "",
    ownerPassportPhoto: "",
    photoFront: null,
    ...(photoWarning ? { photoWarning } : {}),
  };
}

async function storeUpload(carId: string, form: FormData) {
  const front = await filesFrom(form, "registrationFront");
  const back = await filesFrom(form, "registrationBack");
  const cars = await filesFrom(form, "carPhotos");
  if (front[0]) {
    await saveCarImage(carId, "registration-front", "Техпаспорт", front[0]);
  }
  if (back[0]) {
    await saveCarImage(carId, "registration-back", "Техпаспорт", back[0]);
  }
  for (const photo of cars) {
    await saveCarImage(carId, "source", "Фото авто", photo);
  }
}

async function ownedCar(viewer: Viewer, carId: string) {
  const profile = await readProfile(viewer);
  const car = profile.cars.find((item) => item.id === carId);
  if (!car) {
    throw new PortalError("Автомобиль не найден", 404);
  }
  return car;
}

export async function addSourcePhotos(viewer: Viewer, carId: string, form: FormData) {
  await ownedCar(viewer, carId);
  const photos = await filesFrom(form, "carPhotos");
  if (photos.length === 0) {
    throw new PortalError("Добавьте хотя бы одно фото автомобиля", 400);
  }
  for (const photo of photos) {
    await saveCarImage(carId, "source", "Фото авто", photo);
  }
  return ownedCar(viewer, carId);
}

export async function removeSourcePhoto(viewer: Viewer, carId: string, imageId: string) {
  await ownedCar(viewer, carId);
  const rows = await sql<{ id: string }>(
    `delete from "CarImage"
     where id = $1 and "carId" = $2 and kind = 'source'
       and "carId" in (select id from "Car" where id = $2 and "ownerId" = $3)
     returning id`,
    [imageId, carId, viewer.id],
  );
  if (!rows[0]) {
    throw new PortalError("Фото не найдено", 404);
  }
  return ownedCar(viewer, carId);
}

export async function processCarPhotos(viewer: Viewer, carId: string, kind: "catalog" | "minimal" | "studio") {
  await ownedCar(viewer, carId);
  const images = await listCarImages(carId);
  const source = images.find((image) => image.kind === "source");
  if (!source) {
    throw new PortalError("Добавьте хотя бы одно фото автомобиля", 400);
  }
  const bytes = await imageBytes(viewer.id, source.id);
  const mediaType = mediaTypeOf(bytes ?? new Uint8Array());
  if (!bytes || !mediaType) {
    throw new PortalError("Фото не найдено", 404);
  }
  const prompt =
    kind === "studio"
      ? "Поставь этот же автомобиль по центру круглого подиума на светло-серой циклораме. Ракурс, номер, наклейки и повреждения оставь как на фото. Ничего не выдумывай."
      : kind === "minimal"
        ? "Слегка выровняй свет и замени фон на светло-серый. Машину, номер, наклейки и повреждения не меняй."
        : "Собери каталожный вид этого же автомобиля на светлом фоне. Цвет, форму и повреждения сохрани.";
  const edited = await editCarPhoto({ bytes, mediaType }, prompt);
  const labels = { catalog: "Каталог", minimal: "Минимум", studio: "Студия" };
  await saveCarImage(carId, kind, labels[kind], edited.bytes);
  return ownedCar(viewer, carId);
}

export async function reviewsByPlate(raw: string) {
  const plate = raw.trim().toUpperCase();
  if (!plate) {
    return null;
  }
  const cars = await sql<CarRow>(
    `select ${CAR_SELECT} from "Car" c where upper(c."registrationNumber") = $1`,
    [plate],
  );
  const car = cars[0];
  if (!car?.registrationNumber) {
    return null;
  }
  const reviews = await reviewsFor(car.id);
  return {
    registrationNumber: car.registrationNumber,
    make: car.make,
    model: car.model,
    year: car.year,
    reviews: reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      text: review.text,
      reviewer: review.reviewer,
      createdAt: review.createdAt,
    })),
  };
}

export async function leaveReview(body: Record<string, unknown>) {
  const plate = text(body.registrationNumber).toUpperCase();
  const cars = plate
    ? await sql<CarRow>(`select ${CAR_SELECT} from "Car" c where upper(c."registrationNumber") = $1`, [plate])
    : [];
  const car = cars[0];
  if (!car) {
    throw new PortalError("Автомобиль с таким регистрационным номером не найден", 404);
  }
  const rating = body.rating;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new PortalError("Оценка должна быть от 1 до 5", 400);
  }
  const comment = text(body.text).replace(/\s+/g, " ");
  if (!comment) {
    throw new PortalError("Напишите комментарий", 400);
  }
  if (comment.length > 2000) {
    throw new PortalError("Комментарий слишком длинный", 400);
  }
  const id = randomUUID();
  await sql(
    `insert into "Review" (id, "carId", "qrId", rating, text, reviewer) values ($1,$2,$3,$4,$5,$6)`,
    [id, car.id, car.qrId || car.registrationNumber || car.id, rating, comment, "Пассажир по QR"],
  );
  return { id, rating, text: comment, reviewer: "Пассажир по QR", createdAt: new Date().toISOString() };
}

export async function listMembers(viewer: Viewer, profileId: string) {
  await assertProfile(viewer, profileId);
  const rows = await sql<{
    id: string;
    userId: string;
    fullName: string;
    email: string;
    memberRole: string;
    permissions: unknown;
  }>(
    `select m.id, m."userId" as "userId", coalesce(u."fullName", '') as "fullName", coalesce(u.email, '') as email,
      m."memberRole"::text as "memberRole", m.permissions
     from "ProfileMember" m left join "User" u on u.id = m."userId"
     where m."profileId" = $1`,
    [profileId],
  );
  return {
    profileId,
    actorUserId: viewer.id,
    members: rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      fullName: row.fullName,
      email: row.email,
      memberRole: row.memberRole,
      permissions: permissionList(row.permissions),
    })),
  };
}

async function assertProfile(viewer: Viewer, profileId: string) {
  const { profile } = await ensureAccount(viewer);
  if (profile.id === profileId) {
    return profile;
  }
  const rows = await sql<ProfileRow>(
    `select ${PROFILE_SELECT} from "Profile" where id = $1 and "ownerUserId" = $2`,
    [profileId, viewer.id],
  );
  if (!rows[0]) {
    throw new PortalError("Профиль не найден", 404);
  }
  return rows[0];
}

export async function removeOwnedCar(viewer: Viewer, carId: string) {
  const rows = await sql<{ id: string }>(`delete from "Car" where id = $1 and "ownerId" = $2 returning id`, [
    carId,
    viewer.id,
  ]);
  if (!rows[0]) {
    throw new PortalError("Автомобиль не найден", 404);
  }
  return { ok: true };
}

export async function updateOwnedCar(viewer: Viewer, carId: string, body: Record<string, unknown>) {
  const rows = await sql<CarRow>(`select ${CAR_SELECT} from "Car" c where c.id = $1 and c."ownerId" = $2`, [
    carId,
    viewer.id,
  ]);
  if (!rows[0]) {
    throw new PortalError("Автомобиль не найден", 404);
  }
  const current = rows[0];
  const make = text(body.make) || current.make;
  const model = text(body.model) || current.model;
  const yearValue = Number(text(body.year));
  const year = Number.isInteger(yearValue) && yearValue >= 1900 ? yearValue : current.year;
  const plate = text(body.registrationNumber).toUpperCase() || current.registrationNumber;
  const ownerName = text(body.ownerName) || current.ownerName;
  const vin = text(body.vin) || current.vin;
  await sql(
    `update "Car" set make = $3, model = $4, year = $5, vin = $6, "ownerName" = $7, "registrationNumber" = $8
     where id = $1 and "ownerId" = $2`,
    [carId, viewer.id, make, model, year, vin, ownerName, plate],
  );
  return readProfile(viewer);
}

async function assertCanManageMembers(viewer: Viewer, profileId: string) {
  const owned = await sql<ProfileRow>(
    `select ${PROFILE_SELECT} from "Profile" where id = $1 and "ownerUserId" = $2`,
    [profileId, viewer.id],
  );
  if (owned[0]) {
    return;
  }
  const members = await sql<{ permissions: unknown }>(
    `select permissions from "ProfileMember" where "profileId" = $1 and "userId" = $2`,
    [profileId, viewer.id],
  );
  if (!permissionList(members[0]?.permissions).includes("members.manage")) {
    throw new PortalError("Недостаточно прав для управления командой", 403);
  }
}

function knownPermissions(value: unknown, role: string): string[] {
  const allowed = new Set<string>(OWNER_PERMISSIONS);
  const picked = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && allowed.has(item)) : [];
  return picked.length > 0 ? picked : [...(ROLE_DEFAULTS[role] ?? ["profile.read"])];
}

export async function inviteMember(viewer: Viewer, profileId: string, body: Record<string, unknown>) {
  await assertCanManageMembers(viewer, profileId);
  const email = text(body.email).toLowerCase();
  const role = text(body.memberRole);
  if (!email.includes("@")) {
    throw new PortalError("Укажите почту сотрудника", 400);
  }
  if (role !== "DISPATCHER" && role !== "ACCOUNTANT" && role !== "MECHANIC") {
    throw new PortalError("Выберите роль сотрудника", 400);
  }
  const existingUsers = await sql<{ id: string }>(`select id from "User" where lower(email) = $1`, [email]);
  const userId = existingUsers[0]?.id ?? randomUUID();
  if (!existingUsers[0]) {
    await sql(
      `insert into "User" (id, email, "fullName", kind) values ($1,$2,$3,'individual')`,
      [userId, email, email.split("@")[0]],
    );
  }
  const already = await sql<{ id: string }>(
    `select id from "ProfileMember" where "profileId" = $1 and "userId" = $2`,
    [profileId, userId],
  );
  if (already[0]) {
    throw new PortalError("Сотрудник уже в команде", 409);
  }
  const id = randomUUID();
  const permissions = [...(ROLE_DEFAULTS[role] ?? ["profile.read"])];
  await sql(
    `insert into "ProfileMember" (id, "profileId", "userId", "memberRole", permissions)
     values ($1,$2,$3,$4,$5)`,
    [id, profileId, userId, role, permissions],
  );
  return { id, userId, fullName: email.split("@")[0], email, memberRole: role, permissions };
}

export async function changeMember(viewer: Viewer, profileId: string, memberId: string, body: Record<string, unknown>) {
  await assertCanManageMembers(viewer, profileId);
  const role = text(body.memberRole);
  if (role !== "DISPATCHER" && role !== "ACCOUNTANT" && role !== "MECHANIC") {
    throw new PortalError("Выберите роль сотрудника", 400);
  }
  const permissions = knownPermissions(body.permissions, role);
  const rows = await sql<{ id: string }>(
    `update "ProfileMember" set "memberRole" = $3, permissions = $4
     where id = $1 and "profileId" = $2 and "memberRole" <> 'OWNER' returning id`,
    [memberId, profileId, role, permissions],
  );
  if (!rows[0]) {
    throw new PortalError("Сотрудник не найден", 404);
  }
  return { ok: true };
}

export async function removeMember(viewer: Viewer, profileId: string, memberId: string) {
  await assertCanManageMembers(viewer, profileId);
  const rows = await sql<{ id: string }>(
    `delete from "ProfileMember" where id = $1 and "profileId" = $2 and "memberRole" <> 'OWNER' returning id`,
    [memberId, profileId],
  );
  if (!rows[0]) {
    throw new PortalError("Сотрудник не найден", 404);
  }
  return { ok: true };
}

export async function inspectionsForCar(id: string) {
  const cars = await sql<{ id: string }>(`select id from "Car" where id = $1`, [id]);
  if (!cars[0]) {
    return null;
  }
  return sql<{
    id: string;
    carId: string;
    stationAddress: string;
    assignedClass: string;
    certificateId: string;
    qrId: string;
  }>(
    `select id, "carId" as "carId", "stationAddress" as "stationAddress", "assignedClass"::text as "assignedClass",
      "certificateId" as "certificateId", "qrId" as "qrId"
     from "Inspection" where "carId" = $1 order by "inspectedAt" desc`,
    [id],
  );
}
