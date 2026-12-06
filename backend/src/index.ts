import * as cars from "./modules/cars";
import * as inspections from "./modules/inspections";
import * as reviews from "./modules/reviews";
import * as users from "./modules/users";

declare const console: {
  log: (...data: readonly unknown[]) => void;
};

export { cars, inspections, reviews, users };

export const moduleNames = ["users", "cars", "inspections", "reviews"] as const;

export const routeMap = {
  users: users.userRoutes,
  cars: cars.carRoutes,
  inspections: inspections.inspectionRoutes,
  reviews: reviews.reviewRoutes,
} as const;

const sharedPhotos: cars.CarPhotos = {
  style: "catalog",
  background: "neutral",
  angles: {
    спереди: "photos/front.jpg",
    сбоку: "photos/side.jpg",
    сзади: "photos/rear.jpg",
    салон: "photos/interior.jpg",
  },
};

function main(): void {
  const stationAddress = "ul. Marszałkowska 1, Warszawa";
  const owner = users.registerIndividual({
    fullName: "Jan Kowalski",
    email: "jan@example.com",
    roles: ["driver"],
  });
  const station = users.registerLegalEntity({
    companyName: "Serwis Centrum",
    services: ["мойка", "шиномонтаж", "осмотр", "озонация"],
    stationAddress,
  });
  const car = cars.addCar({
    ownerId: owner.id,
    registrationCertificatePhoto: "docs/corolla-tech-passport.jpg",
    ownerPassportPhoto: "docs/kowalski-passport.jpg",
    techPassport: {
      make: "Toyota",
      model: "Corolla",
      year: 2019,
      vin: "NMTKH56E00R123456",
      ownerName: "Jan Kowalski",
    },
    confirmedByUser: true,
    rodoConsentAccepted: true,
    photos: sharedPhotos,
  });
  cars.addCar({
    ownerId: owner.id,
    registrationCertificatePhoto: "docs/passat-tech-passport.jpg",
    ownerPassportPhoto: "docs/kowalski-passport.jpg",
    techPassport: {
      make: "Volkswagen",
      model: "Passat",
      year: 2020,
      vin: "WVWZZZ3CZLE123456",
      ownerName: "Jan Kowalski",
    },
    confirmedByUser: true,
    rodoConsentAccepted: true,
    photos: sharedPhotos,
  });

  const { inspection, certificate } = inspections.recordInspection({
    carId: car.id,
    stationAddress,
    assignedClass: "эконом",
    serviceUserId: station.id,
  });
  reviews.leaveReviewByQr({
    qrId: inspection.qrId,
    rating: 5,
    text: "Чистый салон, водитель приехал вовремя.",
  });

  const storedOwner = users.getUser(owner.id);
  const storedCar = cars.getCar(car.id);
  const ownerRoles =
    storedOwner && storedOwner.kind === "individual" ? storedOwner.roles.join("+") : "none";
  console.log(`modules: ${moduleNames.join(", ")}`);
  console.log(
    `routes=${Object.keys(routeMap).length} ownerRoles=${ownerRoles} cars=${cars.listCarsByOwner(owner.id).length} carClass=${storedCar?.carClass ?? "none"} qr=${inspection.qrId} certificate=${certificate.id} reviews=${reviews.listReviewsForCar(car.id).length} connectionPaid=${station.connectionPaid}`,
  );
}

main();
