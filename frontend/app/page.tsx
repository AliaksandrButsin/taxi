import Link from "next/link";
import { CurrentWorkspace } from "@/components/WorkspaceSwitcher";
import { buttonClass } from "@/components/ui/Button";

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
        <p className="inline-block rounded-badge bg-accent px-2 py-1 text-sm font-medium uppercase tracking-wide text-ink">
          Сертифицированные автомобили
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Каталог такси с осмотром, классом и отзывами по QR
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-muted">
          Один владелец может добавить несколько авто. Осмотр, сертификат и
          отзывы хранятся у конкретной машины, а не у аккаунта.
        </p>
        <Link
          href="/catalog"
          className={buttonClass("primary", "mt-8")}
        >
          Открыть каталог
        </Link>
        <CurrentWorkspace />
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-8 md:grid-cols-3">
        {roles.map((role) => (
          <article
            key={role.title}
            className="rounded-card border border-line bg-surface p-5"
          >
            <h2 className="text-lg font-semibold">{role.title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted">{role.text}</p>
          </article>
        ))}
      </section>

      <section className="mx-auto max-w-6xl px-6 py-10">
        <h2 className="text-2xl font-semibold">Как авто попадает в каталог</h2>
        <ol className="mt-5 space-y-3">
          {steps.map((step, index) => (
            <li
              key={step}
              className="flex gap-4 rounded-card border border-line bg-surface p-4"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-badge bg-accent text-sm font-semibold text-ink">
                {index + 1}
              </span>
              <p className="text-sm leading-6 text-muted">{step}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
