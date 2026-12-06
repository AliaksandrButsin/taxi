import { markAsCarOwner, requireIndividual, type UserId } from "../users";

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
  readonly ownerId: UserId;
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
  ownerId: UserId;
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
  "GET /users/:ownerId/cars": "listCarsByOwner",
} as const;

const cars = new Map<CarId, Car>();
const vins = new Map<string, CarId>();
const qrIndex = new Map<QrId, CarId>();
const carsByOwner = new Map<UserId, CarId[]>();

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

export function addCar(input: AddCarInput): Car {
  requireIndividual(input.ownerId);
  if (input.confirmedByUser !== true) {
    throw new Error("Extracted tech-passport data must be confirmed by the user");
  }
  if (input.rodoConsentAccepted !== true) {
    throw new Error("Polish RODO/GDPR storage consent is required");
  }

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

  markAsCarOwner(input.ownerId);
  const car: Car = {
    id: nextCarId(),
    ownerId: input.ownerId,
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
  const owned = carsByOwner.get(input.ownerId) ?? [];
  owned.push(car.id);
  carsByOwner.set(input.ownerId, owned);
  return car;
}

export function getCar(id: CarId): Car | undefined {
  return cars.get(id);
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

export function listCarsByOwner(ownerId: UserId): readonly Car[] {
  const ids = carsByOwner.get(ownerId) ?? [];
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
