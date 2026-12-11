// frontend/src/components/FilterSidebar.tsx
export function FilterSidebar() {
  return (
    <aside className="w-[280px] shrink-0 hidden lg:block">
      <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 sticky top-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold">Фильтры</h3>
          <button className="text-sm text-[#6B7280]">Сбросить</button>
        </div>

        <div className="space-y-5">
          <div>
            <label className="text-sm font-medium text-[#6B7280]">Марка</label>
            <input className="mt-1 w-full border border-[#E5E7EB] rounded-lg px-3 py-2 text-sm" placeholder="Поиск..." />
          </div>

          <div>
            <label className="text-sm font-medium text-[#6B7280]">Класс</label>
            <div className="mt-2 space-y-1.5 text-sm">
              {['Все', 'Эконом', 'Комфорт', 'Бизнес'].map((item) => (
                <label key={item} className="flex items-center gap-2">
                  <input type="radio" name="class" className="accent-[#FFCC00]" />
                  {item}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-medium text-[#6B7280]">Знак такси</label>
            <div className="mt-2 space-y-1.5 text-sm">
              {['Все', 'С шашкой', 'Без шашки'].map((item) => (
                <label key={item} className="flex items-center gap-2">
                  <input type="checkbox" className="accent-[#FFCC00]" />
                  {item}
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
