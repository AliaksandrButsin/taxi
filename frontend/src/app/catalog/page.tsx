// frontend/src/app/catalog/page.tsx (пример страницы)
import { CarCard } from "../../components/CarCard";
import { FilterSidebar } from "../../components/FilterSidebar";
import { CompareDock } from "../../components/CompareDock";

const demoCars = [
  { id: '1', name: 'Toyota Camry', year: 2023, class: 'Комфорт', price: 65, image: '/car1.jpg', deposit: 0 },
  { id: '2', name: 'Hyundai Sonata', year: 2022, class: 'Эконом', price: 55, image: '/car2.jpg', deposit: 500 },
  { id: '3', name: 'Skoda Octavia', year: 2023, class: 'Комфорт', price: 60, image: '/car3.jpg', deposit: 0 },
];

export default function CatalogPage() {
  return (
    <div className="min-h-screen bg-[#F5F6F8]">
      <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 flex gap-6">
        <FilterSidebar />
        
        <main className="flex-1">
          <h1 className="text-3xl font-bold mb-1">Каталог автомобилей</h1>
          <p className="text-[#6B7280] mb-6">Выберите машину для аренды</p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {demoCars.map((car) => (
              <CarCard key={car.id} car={car} />
            ))}
          </div>
        </main>
      </div>

      {/* Пример док-панели */}
      <CompareDock 
        cars={[{ id: '1', name: 'Toyota Camry', image: '/car1.jpg' }]} 
        onRemove={() => {}} 
        onCompare={() => {}} 
      />
    </div>
  );
}
