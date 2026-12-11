import { Button } from "./ui/Button";

type Car = {
  name: string;
  image: string;
  year: number;
  class: string;
  price: number;
};

export function CarCard({ car }: { car: Car }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
      <div className="relative aspect-[16/10] bg-gray-100">
        <img src={car.image} alt={car.name} className="h-full w-full object-cover" />
      </div>
      <div className="p-4">
        <h2 className="text-xl font-bold">{car.name}</h2>
        <p className="text-sm text-gray-500">
          {car.year} · {car.class}
        </p>
        <p className="price mt-2 text-2xl font-extrabold">{car.price} / сутки</p>
        <Button className="mt-4 w-full">Забронировать</Button>
      </div>
    </div>
  );
}
