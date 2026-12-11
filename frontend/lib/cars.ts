export const CAR_CLASSES = ["эконом", "регуляр", "первый"] as const;
export type CarClass = (typeof CAR_CLASSES)[number];

export const PHOTO_ANGLES = ["спереди", "сбоку", "сзади", "салон"] as const;
export type PhotoAngle = (typeof PHOTO_ANGLES)[number];

export const QR_REVIEWER_LABEL = "Пассажир по QR" as const;

export const carClasses: CarClass[] = [...CAR_CLASSES];
export const photoAngles = PHOTO_ANGLES;

export type TechPassport = {
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
};

export type Car = {
  id: string;
  ownerId: string;
  techPassport: TechPassport;
  carClass: CarClass | null;
  certificateId: string | null;
  qrId: string | null;
  contactsHiddenUntilRequest: true;
};

export type Review = {
  id: string;
  carId: string;
  qrId: string;
  rating: number;
  text: string;
  reviewer: typeof QR_REVIEWER_LABEL;
};

type Inspection = {
  id: string;
  carId: string;
  stationAddress: string;
  assignedClass: CarClass;
  certificateId: string;
  qrId: string;
};

export type CatalogCar = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  carClass: CarClass | null;
  certificate: string;
  qrId: string | null;
  registrationNumber: string | null;
  reviewCount: number;
  vehicleUse: string | null;
  vehicleType: string | null;
  coverUrl: string | null;
};

export type GalleryPhoto = {
  angle: string;
  url: string | null;
};

export type CarDetail = CatalogCar & {
  photos: GalleryPhoto[];
  reviews: Review[];
};

export const cars: Car[] = [
  {
    id: "corolla-2019",
    ownerId: "usr_jan",
    techPassport: {
      make: "Toyota",
      model: "Corolla",
      year: 2019,
      vin: "NMTKH56E00R123456",
      ownerName: "Jan Kowalski",
    },
    carClass: "эконом",
    certificateId: "crt_corolla",
    qrId: "qr_corolla",
    contactsHiddenUntilRequest: true,
  },
  {
    id: "octavia-2021",
    ownerId: "usr_anna",
    techPassport: {
      make: "Skoda",
      model: "Octavia",
      year: 2021,
      vin: "TMBJG7NE5M0123456",
      ownerName: "Anna Nowak",
    },
    carClass: "регуляр",
    certificateId: "crt_octavia",
    qrId: "qr_octavia",
    contactsHiddenUntilRequest: true,
  },
  {
    id: "e-class-2022",
    ownerId: "usr_piotr",
    techPassport: {
      make: "Mercedes-Benz",
      model: "E-Class",
      year: 2022,
      vin: "WDD2130041A654321",
      ownerName: "Piotr Wiśniewski",
    },
    carClass: "первый",
    certificateId: "crt_eclass",
    qrId: "qr_eclass",
    contactsHiddenUntilRequest: true,
  },
  {
    id: "passat-2020",
    ownerId: "usr_jan",
    techPassport: {
      make: "Volkswagen",
      model: "Passat",
      year: 2020,
      vin: "WVWZZZ3CZLE123456",
      ownerName: "Jan Kowalski",
    },
    carClass: null,
    certificateId: null,
    qrId: null,
    contactsHiddenUntilRequest: true,
  },
];

const inspections: Inspection[] = [
  {
    id: "ins_corolla",
    carId: "corolla-2019",
    stationAddress: "ul. Marszałkowska 1, Warszawa",
    assignedClass: "эконом",
    certificateId: "crt_corolla",
    qrId: "qr_corolla",
  },
  {
    id: "ins_octavia",
    carId: "octavia-2021",
    stationAddress: "ul. Marszałkowska 1, Warszawa",
    assignedClass: "регуляр",
    certificateId: "crt_octavia",
    qrId: "qr_octavia",
  },
  {
    id: "ins_eclass",
    carId: "e-class-2022",
    stationAddress: "ul. Puławska 10, Warszawa",
    assignedClass: "первый",
    certificateId: "crt_eclass",
    qrId: "qr_eclass",
  },
];

const reviews: Review[] = [
  {
    id: "rev_corolla",
    carId: "corolla-2019",
    qrId: "qr_corolla",
    rating: 5,
    text: "Чистый салон, водитель приехал вовремя.",
    reviewer: QR_REVIEWER_LABEL,
  },
  {
    id: "rev_octavia_1",
    carId: "octavia-2021",
    qrId: "qr_octavia",
    rating: 4,
    text: "Спокойная поездка, кондиционер работал.",
    reviewer: QR_REVIEWER_LABEL,
  },
  {
    id: "rev_octavia_2",
    carId: "octavia-2021",
    qrId: "qr_octavia",
    rating: 5,
    text: "Машина как на фото в каталоге.",
    reviewer: QR_REVIEWER_LABEL,
  },
  {
    id: "rev_eclass",
    carId: "e-class-2022",
    qrId: "qr_eclass",
    rating: 5,
    text: "Тихий салон и аккуратная подача.",
    reviewer: QR_REVIEWER_LABEL,
  },
];

function reviewsFor(carId: string) {
  return reviews.filter((review) => review.carId === carId);
}

function certificateLabel(car: Car) {
  const inspection = inspections.find((item) => item.carId === car.id);
  if (!inspection) {
    return "Ожидает осмотр";
  }
  return `Осмотр пройден, класс ${inspection.assignedClass}. ${inspection.stationAddress}`;
}

function toCatalogCar(car: Car): CatalogCar {
  const passport = car.techPassport;
  return {
    id: car.id,
    ownerId: car.ownerId,
    make: passport.make,
    model: passport.model,
    year: passport.year,
    vin: passport.vin,
    ownerName: passport.ownerName,
    carClass: car.carClass,
    certificate: certificateLabel(car),
    qrId: car.qrId,
    registrationNumber: null,
    reviewCount: reviewsFor(car.id).length,
    vehicleUse: null,
    vehicleType: null,
    coverUrl: null,
  };
}

export function listCatalogCars(): CatalogCar[] {
  return cars.map(toCatalogCar);
}

export function listReviewsForCar(carId: string): Review[] {
  return reviewsFor(carId);
}

export function listInspectionsForCar(carId: string): Inspection[] {
  return inspections.filter((inspection) => inspection.carId === carId);
}

export function getCarDetail(id: string): CarDetail | undefined {
  const car = cars.find((item) => item.id === id);
  if (!car) {
    return undefined;
  }
  return {
    ...toCatalogCar(car),
    photos: PHOTO_ANGLES.map((angle) => ({ angle, url: null })),
    reviews: listReviewsForCar(car.id),
  };
}
