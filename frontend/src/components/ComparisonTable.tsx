// frontend/src/components/ComparisonTable.tsx
import { Button } from "./ui/Button";

interface CompareCar {
  id: string;
  name: string;
  image: string;
  price: number;
  deposit: number;
  mileage: number;
  class: string;
  passengers: number;
}

export function ComparisonTable({ cars }: { cars: CompareCar[] }) {
  const params: Array<{ key: "price" | "deposit" | "mileage" | "passengers"; label: string; unit: string; best: "min" | "max" }> = [
    { key: "price", label: "Цена / сутки", unit: "zł", best: "min" },
    { key: "deposit", label: "Депозит", unit: "zł", best: "min" },
    { key: "mileage", label: "Пробег", unit: "км", best: "min" },
    { key: "passengers", label: "Мест", unit: "", best: "max" },
  ];

  const getBest = (key: string, best: 'min' | 'max') => {
    const values = cars.map(c => c[key as keyof CompareCar] as number);
    return best === 'min' ? Math.min(...values) : Math.max(...values);
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E5E7EB] overflow-x-auto">
      <table className="w-full min-w-[800px]">
        <thead className="sticky top-0 bg-white z-10">
          <tr className="border-b border-[#E5E7EB]">
            <th className="w-40 p-4 text-left text-sm font-medium text-[#6B7280] sticky left-0 bg-white">Параметр</th>
            {cars.map(car => (
              <th key={car.id} className="p-4 text-center min-w-[180px]">
                <img src={car.image} alt="" className="w-28 h-16 object-cover rounded-lg mx-auto mb-2" />
                <div className="font-bold">{car.name}</div>
                <div className="text-xl font-extrabold tabular-nums mt-1">{car.price} zł</div>
                <Button className="mt-2 text-sm h-9">Бронь</Button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {params.map(param => {
            const bestValue = getBest(param.key, param.best);
            return (
              <tr key={param.key} className="border-b border-[#E5E7EB]">
                <td className="p-4 text-sm font-medium text-[#4B5563] sticky left-0 bg-[#F9FAFB]">{param.label}</td>
                {cars.map(car => {
                  const value = car[param.key as keyof CompareCar] as number;
                  const isBest = value === bestValue;
                  return (
                    <td key={car.id} className={`p-4 text-center text-sm font-semibold tabular-nums ${isBest ? 'bg-[#DCFCE7] text-[#15803D]' : ''}`}>
                      {value} {param.unit}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
