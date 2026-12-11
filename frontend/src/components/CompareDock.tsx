// frontend/src/components/CompareDock.tsx
import { Button } from "./ui/Button";

interface SelectedCar {
  id: string;
  name: string;
  image: string;
}

export function CompareDock({ 
  cars, 
  onRemove, 
  onCompare 
}: { 
  cars: SelectedCar[]; 
  onRemove: (id: string) => void;
  onCompare: () => void;
}) {
  if (cars.length === 0) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 bg-[#18181B] text-white px-4 py-3 shadow-[0_-4px_20px_rgba(24,24,27,0.08)]">
      <div className="max-w-[1280px] mx-auto flex items-center gap-4">
        <div className="flex items-center gap-3 flex-1 overflow-x-auto">
          {cars.map((car) => (
            <div key={car.id} className="flex items-center gap-2 bg-white/10 rounded-lg pr-2 shrink-0">
              <img src={car.image} alt="" className="w-10 h-7 object-cover rounded" />
              <span className="text-sm max-w-[100px] truncate">{car.name}</span>
              <button onClick={() => onRemove(car.id)} className="text-white/70 hover:text-white">×</button>
            </div>
          ))}
        </div>
        
        <Button onClick={onCompare} className="shrink-0">
          Сравнить ({cars.length} из 5)
        </Button>
      </div>
    </div>
  );
}
