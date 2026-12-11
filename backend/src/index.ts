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
  const company = users.createProfile({
    ownerUserId: owner.id,
    type: "LEGAL_ENTITY",
    name: "Kowalski Taxi",
  });
  const car = cars.addCar({
    ownerProfileId: company.id,
    ownerUserId: owner.id,
    registrationCertificatePhoto: "docs/corolla-tech-passport.jpg",
    ownerPassportPhoto: "docs/kowalski-passport.jpg",
    techPassport: {
      make: "Toyota",
      model: "Corolla",
      year: 2019,
      vin: "NMTKH56E00R123456",
      ownerName: "Kowalski Taxi",
    },
    confirmedByUser: true,
    rodoConsentAccepted: true,
    photos: sharedPhotos,
  });
  cars.addCar({
    ownerProfileId: company.id,
    ownerUserId: owner.id,
    registrationCertificatePhoto: "docs/passat-tech-passport.jpg",
    ownerPassportPhoto: "docs/kowalski-passport.jpg",
    techPassport: {
      make: "Volkswagen",
      model: "Passat",
      year: 2020,
      vin: "WVWZZZ3CZLE123456",
      ownerName: "Kowalski Taxi",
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

  const anna = users.createUser({
    email: "anna@example.com",
    fullName: "Anna Nowak",
    passwordHash: "hash",
  });
  const annaCompany = users.createProfile({
    ownerUserId: anna.id,
    type: "LEGAL_ENTITY",
    name: "Nowak Taxi",
  });
  const annaCar = cars.addCar({
    ownerProfileId: annaCompany.id,
    ownerUserId: anna.id,
    registrationCertificatePhoto: "docs/anna-tech-passport.jpg",
    ownerPassportPhoto: "docs/anna-passport.jpg",
    techPassport: {
      make: "Skoda",
      model: "Octavia",
      year: 2021,
      vin: "TMBJJ7NE5L0123456",
      ownerName: "Nowak Taxi",
    },
    confirmedByUser: true,
    rodoConsentAccepted: true,
    photos: sharedPhotos,
  });
  const dispatcher = users.createUser({
    email: "dispatcher@example.com",
    fullName: "Ola Wisniewska",
    passwordHash: "hash",
  });
  users.inviteMember({
    profileId: annaCompany.id,
    actorUserId: anna.id,
    memberUserId: dispatcher.id,
    memberRole: "DISPATCHER",
  });
  const stranger = users.createUser({
    email: "stranger@example.com",
    fullName: "Piotr Zielinski",
    passwordHash: "hash",
  });
  const annaCars = cars.listCarsByProfile(annaCompany.id, anna.id).length;
  const dispatcherCars = cars.listCarsByProfile(annaCompany.id, dispatcher.id).length;
  const dispatcherCar = cars.getCar(annaCar.id, dispatcher.id)?.techPassport.model ?? "hidden";
  let strangerList = "allowed";
  try {
    cars.listCarsByProfile(annaCompany.id, stranger.id);
  } catch (error) {
    strangerList = error instanceof Error ? error.message : "denied";
  }
  let strangerCar = "allowed";
  try {
    cars.getCar(annaCar.id, stranger.id);
  } catch (error) {
    strangerCar = error instanceof Error ? error.message : "denied";
  }

  const storedOwner = users.getUser(owner.id);
  const storedCar = cars.getCar(car.id, owner.id);
  const ownerRoles =
    storedOwner && storedOwner.kind === "individual" ? storedOwner.roles.join("+") : "none";
  console.log(`modules: ${moduleNames.join(", ")}`);
  console.log(
    `routes=${Object.keys(routeMap).length} ownerRoles=${ownerRoles} cars=${cars.listCarsByProfile(company.id, owner.id).length} profile=${car.ownerProfileId} carClass=${storedCar?.carClass ?? "none"} qr=${inspection.qrId} certificate=${certificate.id} reviews=${reviews.listReviewsForCar(car.id).length} connectionPaid=${station.connectionPaid}`,
  );
  console.log(
    `annaCars=${annaCars} dispatcherCars=${dispatcherCars} dispatcherCar=${dispatcherCar} strangerList=${strangerList} strangerCar=${strangerCar}`,
  );
}

main();
