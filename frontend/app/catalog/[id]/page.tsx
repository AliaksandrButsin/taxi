import Link from "next/link";
import { getCar, photoAngles } from "@/lib/cars";
import RequestButton from "@/components/RequestButton";

export default function CarCardPage({ params }: { params: { id: string } }) {
  const car = getCar(params.id);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <Link href="/catalog" className="text-sm text-amber-800 hover:underline">
        Назад в каталог
      </Link>
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-stone-500">
        Заглушка карточки
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">
        {car ? `${car.make} ${car.model}` : "Автомобиль"}
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-stone-600">
        {car
          ? "Данные ниже показывают состав карточки. Заявка пока не уходит на сервер, контакты владельца скрыты."
          : "Такого автомобиля в демо-каталоге нет. Макет карточки всё равно показывает, какие блоки здесь будут."}
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Четыре ракурса</h2>
        <p className="mt-1 text-sm text-stone-600">
          Фото генерируются в одном стиле и на одном фоне.
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {photoAngles.map((angle) => (
            <li
              key={angle}
              className="flex h-36 items-end rounded-2xl border border-stone-200 bg-stone-200 p-3 text-sm text-stone-700"
            >
              {angle}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8 grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-lg font-semibold">Техпаспорт</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Марка</dt>
              <dd>{car?.make ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Модель</dt>
              <dd>{car?.model ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Год</dt>
              <dd>{car?.year ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">VIN</dt>
              <dd className="text-right">{car?.vin ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-stone-500">Владелец</dt>
              <dd>{car?.owner ?? "—"}</dd>
            </div>
          </dl>
        </article>

        <article className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-lg font-semibold">Класс и сертификат</h2>
          <p className="mt-3 text-sm">
            Класс: {car?.carClass ?? "будет присвоен после осмотра"}
          </p>
          <p className="mt-2 text-sm text-stone-600">
            {car?.certificate ?? "Сертификат появится после осмотра на техстанции."}
          </p>
          <RequestButton />
        </article>
      </section>

      <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Отзывы этого авто</h2>
        {car && car.reviews.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {car.reviews.map((review) => (
              <li key={review.id} className="text-sm">
                <p className="font-medium">
                  {review.author} · {review.rating}/5
                </p>
                <p className="text-stone-600">{review.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-stone-600">
            Отзывов пока нет. Пассажир оставляет их без регистрации, сканируя QR
            этой машины.
          </p>
        )}
      </section>
    </main>
  );
}
