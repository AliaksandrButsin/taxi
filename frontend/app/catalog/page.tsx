import CatalogBrowser from "@/components/CatalogBrowser";

export default function CatalogPage() {
  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">
        Каталог автомобилей
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
        Список приходит с /api/cars. Поиск, фильтр по классу и сравнение
        нескольких машин остаются в браузере. В карточке — фото с четырёх
        ракурсов, данные техпаспорта, сертификат и отзывы.
      </p>
      <div className="mt-8">
        <CatalogBrowser />
      </div>
    </main>
  );
}
