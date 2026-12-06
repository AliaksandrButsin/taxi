import { assignCertification, requireCar, type CarClass, type CarId, type CertificateId, type QrId } from "../cars";
import { getUser, type UserId } from "../users";

export interface Certificate {
  readonly id: CertificateId;
  readonly carId: CarId;
  readonly carClass: CarClass;
  readonly stationAddress: string;
  readonly issuedAt: string;
}

export interface Inspection {
  readonly id: string;
  readonly carId: CarId;
  readonly stationAddress: string;
  readonly serviceUserId: UserId | null;
  readonly assignedClass: CarClass;
  readonly certificateId: CertificateId;
  readonly qrId: QrId;
  readonly inspectedAt: string;
}

export interface RecordInspectionInput {
  carId: CarId;
  stationAddress: string;
  assignedClass: CarClass;
  /** Registered legal entity that offers осмотр, when the station is on the portal. */
  serviceUserId?: UserId;
  inspectedAt?: string;
}

export interface InspectionResult {
  readonly inspection: Inspection;
  readonly certificate: Certificate;
}

export const inspectionRoutes = {
  "POST /cars/:carId/inspections": "recordInspection",
  "GET /cars/:carId/inspections": "listInspectionsForCar",
  "GET /certificates/:id": "getCertificate",
} as const;

const inspections = new Map<string, Inspection>();
const certificates = new Map<CertificateId, Certificate>();
const inspectionsByCar = new Map<CarId, string[]>();

let sequence = 0;

function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}_${sequence.toString(36)}`;
}

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${field} is required`);
  }
  return trimmed;
}

function assertTimestamp(value: string | undefined): string {
  if (value === undefined) {
    return new Date().toISOString();
  }
  const trimmed = value.trim();
  if (Number.isNaN(Date.parse(trimmed))) {
    throw new Error("inspectedAt is invalid");
  }
  return new Date(trimmed).toISOString();
}

function assertStation(serviceUserId: UserId | undefined): UserId | null {
  if (serviceUserId === undefined) {
    return null;
  }
  const service = getUser(serviceUserId);
  if (!service || service.kind !== "legal_entity") {
    throw new Error("Inspection station must be a registered legal-entity service");
  }
  if (!service.services.includes("осмотр")) {
    throw new Error("This service does not perform inspections");
  }
  return service.id;
}

export function recordInspection(input: RecordInspectionInput): InspectionResult {
  const car = requireCar(input.carId);
  const stationAddress = requiredText(input.stationAddress, "stationAddress");
  const serviceUserId = assertStation(input.serviceUserId);
  const inspectedAt = assertTimestamp(input.inspectedAt);
  const certificate: Certificate = {
    id: nextId("crt"),
    carId: car.id,
    carClass: input.assignedClass,
    stationAddress,
    issuedAt: inspectedAt,
  };
  const updated = assignCertification(car.id, {
    carClass: input.assignedClass,
    certificateId: certificate.id,
  });
  if (!updated.qrId) {
    throw new Error("Inspection did not issue a QR code");
  }
  const inspection: Inspection = {
    id: nextId("ins"),
    carId: car.id,
    stationAddress,
    serviceUserId,
    assignedClass: updated.carClass ?? input.assignedClass,
    certificateId: certificate.id,
    qrId: updated.qrId,
    inspectedAt,
  };
  certificates.set(certificate.id, certificate);
  inspections.set(inspection.id, inspection);
  const history = inspectionsByCar.get(car.id) ?? [];
  history.push(inspection.id);
  inspectionsByCar.set(car.id, history);
  return { inspection, certificate };
}

export function getCertificate(id: CertificateId): Certificate | undefined {
  return certificates.get(id);
}

export function listInspectionsForCar(carId: CarId): readonly Inspection[] {
  const ids = inspectionsByCar.get(carId) ?? [];
  return ids
    .map((id) => inspections.get(id))
    .filter((inspection): inspection is Inspection => inspection !== undefined);
}
