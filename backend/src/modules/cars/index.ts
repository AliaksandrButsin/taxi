import {
  assertCarOwnerProfile,
  canViewProfileCars,
  requireProfile,
  type ProfileId,
  type UserId,
} from "../users";

export type CarId = string;
export type QrId = string;
export type CertificateId = string;

/** Assigned by a station inspection: эконом / регуляр / первый. */
export const CAR_CLASSES = ["эконом", "регуляр", "первый"] as const;
export type CarClass = (typeof CAR_CLASSES)[number];

/** Four catalog angles. One shared style and one shared background. */
export const PHOTO_ANGLES = ["спереди", "сбоку", "сзади", "салон"] as const;
export type PhotoAngle = (typeof PHOTO_ANGLES)[number];

export interface TechPassport {
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly vin: string;
  readonly ownerName: string;
}

export interface CarPhotos {
  readonly style: string;
  readonly background: string;
  readonly angles: Readonly<Record<PhotoAngle, string>>;
}

export interface RodoConsent {
  readonly accepted: true;
  readonly regime: "PL-RODO";
  readonly acceptedAt: string;
}

export interface Car {
  readonly id: CarId;
  /**
   * Login account that confirmed the registration.
   * Kept for older lookups. The profile in ownerProfileId is the owner.
   * TODO: cars-http.ts and profile-http.ts still load cars by this user id only.
   */
  readonly ownerId: UserId;
  /** Profile that owns the car. Required. */
  readonly ownerProfileId: ProfileId;
  readonly techPassport: TechPassport;
  readonly registrationCertificatePhoto: string;
  readonly ownerPassportPhoto: string;
  readonly confirmedByUser: true;
  readonly rodoConsent: RodoConsent;
  readonly photos: CarPhotos;
  readonly carClass: CarClass | null;
  readonly certificateId: CertificateId | null;
  readonly qrId: QrId | null;
  /** Contacts stay hidden until a request. Requests are outside this skeleton. */
  readonly contactsHiddenUntilRequest: true;
}

export interface AddCarInput {
  /** Profile that will own the car. */
  ownerProfileId: ProfileId;
  /** User performing the registration. Defaults to the profile owner. */
  ownerUserId?: UserId;
  registrationCertificatePhoto: string;
  ownerPassportPhoto: string;
  /** Tech-passport fields after AI extraction and the user's confirmation. */
  techPassport: TechPassport;
  confirmedByUser: boolean;
  rodoConsentAccepted: boolean;
  photos: CarPhotos;
}

export interface CertificationAssignment {
  carClass: CarClass;
  certificateId: CertificateId;
}

export const carRoutes = {
  "POST /cars": "addCar",
  "GET /cars/:id": "getCar",
  "GET /cars/qr/:qrId": "getCarByQr",
  /** TODO: drop once callers use GET /profiles/:profileId/cars. */
  "GET /users/:ownerId/cars": "listCarsByOwner",
  "GET /profiles/:profileId/cars": "listCarsByProfile",
} as const;

const cars = new Map<CarId, Car>();
const vins = new Map<string, CarId>();
const qrIndex = new Map<QrId, CarId>();
/** TODO: user-id index is compatibility only. New reads go through carsByProfile. */
const carsByOwner = new Map<UserId, CarId[]>();
const carsByProfile = new Map<ProfileId, CarId[]>();

let carSequence = 0;
let qrSequence = 0;

function nextCarId(): string {
  carSequence += 1;
  return `car_${carSequence.toString(36)}`;
}

function nextQrId(): string {
  qrSequence += 1;
  return `qr_${qrSequence.toString(36)}`;
}

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${field} is required`);
  }
  return trimmed;
}

function assertTechPassport(value: TechPassport): TechPassport {
  const year = value.year;
  const maxYear = new Date().getFullYear() + 1;
  if (!Number.isInteger(year) || year < 1980 || year > maxYear) {
    throw new Error("techPassport.year is invalid");
  }
  const vin = requiredText(value.vin, "techPassport.vin").replace(/\s+/g, "").toUpperCase();
  if (vin.length < 11 || vin.length > 17) {
    throw new Error("techPassport.vin is invalid");
  }
  return {
    make: requiredText(value.make, "techPassport.make"),
    model: requiredText(value.model, "techPassport.model"),
    year,
    vin,
    ownerName: requiredText(value.ownerName, "techPassport.ownerName"),
  };
}

function assertPhotos(photos: CarPhotos): CarPhotos {
  const style = requiredText(photos.style, "photos.style");
  const background = requiredText(photos.background, "photos.background");
  const angles = {} as Record<PhotoAngle, string>;
  for (const angle of PHOTO_ANGLES) {
    const file = photos.angles?.[angle];
    if (typeof file !== "string") {
      throw new Error(`photos.angles.${angle} is required`);
    }
    angles[angle] = requiredText(file, `photos.angles.${angle}`);
  }
  return { style, background, angles };
}

function saveCar(car: Car): Car {
  cars.set(car.id, car);
  if (car.qrId) {
    qrIndex.set(car.qrId, car.id);
  }
  return car;
}

/**
 * Registers a car to a profile.
 * The acting user must be the profile owner or a member with cars.manage.
 */
export function addCar(input: AddCarInput): Car {
  if (input.confirmedByUser !== true) {
    throw new Error("Extracted tech-passport data must be confirmed by the user");
  }
  if (input.rodoConsentAccepted !== true) {
    throw new Error("Polish RODO/GDPR storage consent is required");
  }

  const profile = requireProfile(input.ownerProfileId);
  const actorUserId = input.ownerUserId ?? profile.ownerUserId;
  const ownerProfileId = assertCarOwnerProfile(profile.id, actorUserId);

  const techPassport = assertTechPassport(input.techPassport);
  if (vins.has(techPassport.vin)) {
    throw new Error("A car with this VIN is already registered");
  }
  const photos = assertPhotos(input.photos);
  const registrationCertificatePhoto = requiredText(
    input.registrationCertificatePhoto,
    "registrationCertificatePhoto",
  );
  const ownerPassportPhoto = requiredText(input.ownerPassportPhoto, "ownerPassportPhoto");

  const car: Car = {
    id: nextCarId(),
    ownerId: actorUserId,
    ownerProfileId,
    techPassport,
    registrationCertificatePhoto,
    ownerPassportPhoto,
    confirmedByUser: true,
    rodoConsent: {
      accepted: true,
      regime: "PL-RODO",
      acceptedAt: new Date().toISOString(),
    },
    photos,
    carClass: null,
    certificateId: null,
    qrId: null,
    contactsHiddenUntilRequest: true,
  };
  saveCar(car);
  vins.set(techPassport.vin, car.id);
  const owned = carsByOwner.get(actorUserId) ?? [];
  owned.push(car.id);
  carsByOwner.set(actorUserId, owned);
  const listed = carsByProfile.get(ownerProfileId) ?? [];
  listed.push(car.id);
  carsByProfile.set(ownerProfileId, listed);
  return car;
}

function assertCanViewCars(profileId: ProfileId, actorUserId: UserId): void {
  if (!canViewProfileCars(profileId, actorUserId)) {
    throw new Error("Not allowed to view cars for this profile");
  }
}

/** One car, when this user may view the profile that owns it. Missing cars stay undefined. */
export function getCar(id: CarId, actorUserId: UserId): Car | undefined {
  const car = cars.get(id);
  if (!car) {
    return undefined;
  }
  assertCanViewCars(car.ownerProfileId, actorUserId);
  return car;
}

export function requireCar(id: CarId): Car {
  const car = cars.get(id);
  if (!car) {
    throw new Error(`Car not found: ${id}`);
  }
  return car;
}

export function getCarByQr(qrId: QrId): Car | undefined {
  const carId = qrIndex.get(qrId);
  return carId ? cars.get(carId) : undefined;
}

/**
 * Cars whose registration was confirmed by this user.
 * TODO: prefer listCarsByProfile. This misses cars a member registered for a shared profile.
 */
export function listCarsByOwner(ownerId: UserId): readonly Car[] {
  const ids = carsByOwner.get(ownerId) ?? [];
  return ids.map((id) => cars.get(id)).filter((car): car is Car => car !== undefined);
}

/** Cars of one profile. The user must be a member or hold cars.view / cars.manage. */
export function listCarsByProfile(profileId: ProfileId, actorUserId: UserId): readonly Car[] {
  requireProfile(profileId);
  assertCanViewCars(profileId, actorUserId);
  const ids = carsByProfile.get(profileId) ?? [];
  return ids.map((id) => cars.get(id)).filter((car): car is Car => car !== undefined);
}

/**
 * Inspection result for this car. The first call issues the car QR.
 * Later calls keep that QR and point the car at the latest certificate.
 */
export function assignCertification(carId: CarId, result: CertificationAssignment): Car {
  const car = requireCar(carId);
  if (!(CAR_CLASSES as readonly string[]).includes(result.carClass)) {
    throw new Error(`Unknown car class: ${String(result.carClass)}`);
  }
  const certificateId = requiredText(result.certificateId, "certificateId");
  return saveCar({
    ...car,
    carClass: result.carClass,
    certificateId,
    qrId: car.qrId ?? nextQrId(),
  });
}
