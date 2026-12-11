import Link from "next/link";
import VerificationBlock from "@/components/VerificationBlock";

const roles = [
  {
    title: "Физлицо",
    text: "Один аккаунт для водителя и владельца. Машину можно зарегистрировать как такси.",
  },
  {
    title: "Юрлицо / сервис",
    text: "Регистрация бесплатная, подключение платное. Мойка, шиномонтаж, осмотр, озонация.",
  },
  {
    title: "Пассажир",
    text: "Без регистрации. Сканирует QR на авто и оставляет отзыв именно этой машине.",
  },
];

const steps = [
  "Владелец загружает техпаспорт и паспорт, AI заполняет данные, человек их подтверждает и принимает соглашение RODO/GDPR.",
  "На техстанции проходит осмотр. Авто получает класс: эконом, регуляр или первый, и свой QR-код.",
  "В каталоге машину можно найти, сравнить с другими и открыть заявку. Контакты не показываются до заявки.",
];

export default function HomePage() {
  return (
    <main>
      <section className="mx-auto max-w-6xl px-6 py-16">
        <p className="text-sm font-medium uppercase tracking-wide text-amber-800">
          Сертифицированные автомобили
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Каталог такси с осмотром, классом и отзывами по QR
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-stone-600">
          Один владелец может добавить несколько авто. Осмотр, сертификат и
          отзывы хранятся у конкретной машины, а не у аккаунта.
        </p>
        <Link
          href="/catalog"
          className="mt-8 inline-block rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700"
        >
          Открыть каталог
        </Link>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-8 md:grid-cols-3">
        {roles.map((role) => (
          <article
            key={role.title}
            className="rounded-2xl border border-stone-200 bg-white p-5"
          >
            <h2 className="text-lg font-semibold">{role.title}</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">{role.text}</p>
          </article>
        ))}
      </section>

      <section className="mx-auto max-w-6xl px-6 py-10">
        <h2 className="text-2xl font-semibold">Как авто попадает в каталог</h2>
        <ol className="mt-5 space-y-3">
          {steps.map((step, index) => (
            <li
              key={step}
              className="flex gap-4 rounded-2xl border border-stone-200 bg-white p-4"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-sm font-semibold text-amber-900">
                {index + 1}
              </span>
              <p className="text-sm leading-6 text-stone-700">{step}</p>
            </li>
          ))}
        </ol>
      </section>
      <VerificationBlock />
    </main>
  );
}
