export type CarClass = "эконом" | "регуляр" | "первый";

export type Review = {
  id: string;
  author: string;
  rating: number;
  text: string;
};

export type Car = {
  id: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  owner: string;
  carClass: CarClass;
  certificate: string;
  reviews: Review[];
};

export const photoAngles = ["спереди", "сбоку", "сзади", "салон"] as const;

export const carClasses: CarClass[] = ["эконом", "регуляр", "первый"];

export const cars: Car[] = [
  {
    id: "corolla-2019",
    make: "Toyota",
    model: "Corolla",
    year: 2019,
    vin: "NMTKH56E00R123456",
    owner: "Jan Kowalski",
    carClass: "эконом",
    certificate: "Осмотр пройден, класс эконом",
    reviews: [
      {
        id: "r1",
        author: "Пассажир по QR",
        rating: 5,
        text: "Чистый салон, водитель приехал вовремя.",
      },
    ],
  },
  {
    id: "octavia-2021",
    make: "Skoda",
    model: "Octavia",
    year: 2021,
    vin: "TMBJG7NE5M0123456",
    owner: "Anna Nowak",
    carClass: "регуляр",
    certificate: "Осмотр пройден, класс регуляр",
    reviews: [
      {
        id: "r2",
        author: "Пассажир по QR",
        rating: 4,
        text: "Спокойная поездка, кондиционер работал.",
      },
      {
        id: "r3",
        author: "Пассажир по QR",
        rating: 5,
        text: "Машина как на фото в каталоге.",
      },
    ],
  },
  {
    id: "e-class-2022",
    make: "Mercedes-Benz",
    model: "E-Class",
    year: 2022,
    vin: "WDD2130041A654321",
    owner: "Piotr Wiśniewski",
    carClass: "первый",
    certificate: "Осмотр пройден, класс первый",
    reviews: [
      {
        id: "r4",
        author: "Пассажир по QR",
        rating: 5,
        text: "Тихий салон и аккуратная подача.",
      },
    ],
  },
  {
    id: "passat-2020",
    make: "Volkswagen",
    model: "Passat",
    year: 2020,
    vin: "WVWZZZ3CZLE123456",
    owner: "Jan Kowalski",
    carClass: "регуляр",
    certificate: "Ожидает осмотр",
    reviews: [],
  },
];

export function getCar(id: string) {
  return cars.find((car) => car.id === id);
}
