import CatalogBrowser from "@/components/CatalogBrowser";

export default function CatalogPage({
  searchParams,
}: {
  searchParams?: { added?: string | string[]; photos?: string | string[] };
}) {
  const added = typeof searchParams?.added === "string";
  const photosFailed = searchParams?.photos === "failed";

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      {added ? (
        <p className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          {photosFailed
            ? "Автомобиль сохранён. Фото не сгенерировались, в карточке пока пустая галерея."
            : "Автомобиль сохранён и есть в каталоге."}
        </p>
      ) : null}
      <h1 className="text-3xl font-semibold tracking-tight">
        Каталог автомобилей
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
        Список читается из базы. Поиск, фильтр по классу и сравнение
        нескольких машин остаются в браузере. В карточке — фото с четырёх
        ракурсов, данные техпаспорта, сертификат и отзывы.
      </p>
      <div className="mt-8">
        <CatalogBrowser />
      </div>
    </main>
  );
}
