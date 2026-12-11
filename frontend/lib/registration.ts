export const VEHICLE_USES = ["Такси", "Авто для регистрации в такси"] as const;
export type VehicleUse = (typeof VEHICLE_USES)[number];

export type DocumentKind = "permanent" | "temporary";

export type RegistrationDraft = {
  documentKind: DocumentKind;
  year: string;
  ownerName: string;
  pesel: string;
  postalCode: string;
  city: string;
  street: string;
  building: string;
  secondOwnerName: string;
  secondPesel: string;
  secondPostalCode: string;
  secondCity: string;
  secondStreet: string;
  secondBuilding: string;
  registrationNumber: string;
  make: string;
  vehicleType: string;
  model: string;
  vin: string;
  firstRegistrationDate: string;
  issueDate: string;
  validUntil: string;
  issuingAuthority: string;
  blankNumber: string;
  fuel: string;
  massNotes: string;
  vehicleUse: VehicleUse;
  twoOwners: boolean;
};

function clean(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function addressLine(parts: string[]): string {
  return parts.map(clean).filter((part) => part.length > 0).join(", ");
}

function meaningful(value: string): string {
  const text = clean(value);
  return text.length === 0 || /^[-–—._\s]+$/.test(text) ? "" : text;
}

function same(left: string, right: string): boolean {
  return left.toLocaleLowerCase("pl") === right.toLocaleLowerCase("pl");
}

type OwnerFields = Pick<
  RegistrationDraft,
  | "ownerName"
  | "pesel"
  | "postalCode"
  | "city"
  | "street"
  | "building"
  | "secondOwnerName"
  | "secondPesel"
  | "secondPostalCode"
  | "secondCity"
  | "secondStreet"
  | "secondBuilding"
>;

/** Same rule as the server: C.2 is a second owner only when a filled part differs from C.1. */
export function ownersDiffer(draft: OwnerFields): boolean {
  const pairs: Array<[string, string]> = [
    [meaningful(draft.secondOwnerName), meaningful(draft.ownerName)],
    [meaningful(draft.secondPesel), meaningful(draft.pesel)],
    [
      addressLine([
        draft.secondPostalCode,
        draft.secondCity,
        draft.secondStreet,
        draft.secondBuilding,
      ].map(meaningful)),
      addressLine([draft.postalCode, draft.city, draft.street, draft.building].map(meaningful)),
    ],
  ];
  const filled = pairs.filter(([second]) => second.length > 0);
  if (filled.length === 0) {
    return false;
  }
  return filled.some(([second, first]) => !same(second, first));
}

const TEXT_KEYS = [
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
  "firstRegistrationDate",
  "issueDate",
  "validUntil",
  "issuingAuthority",
  "blankNumber",
  "fuel",
  "massNotes",
] as const;

export function completeDraft(value: RegistrationDraft): RegistrationDraft {
  const draft: RegistrationDraft = { ...value };
  for (const key of TEXT_KEYS) {
    if (typeof draft[key] !== "string") {
      draft[key] = "";
    }
  }
  draft.documentKind = draft.documentKind === "temporary" ? "temporary" : "permanent";
  draft.twoOwners = ownersDiffer(draft);
  return draft;
}

export function isRegistrationDraft(value: unknown): value is RegistrationDraft {
  if (!value || typeof value !== "object") {
    return false;
  }
  const draft = value as Partial<RegistrationDraft>;
  return (
    typeof draft.make === "string" &&
    typeof draft.model === "string" &&
    typeof draft.vin === "string" &&
    typeof draft.ownerName === "string" &&
    (draft.vehicleUse === "Такси" ||
      draft.vehicleUse === "Авто для регистрации в такси")
  );
}
