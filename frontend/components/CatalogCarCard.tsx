import Link from "next/link";
import { PrivatePhoto } from "@/components/PrivatePhoto";
import { buttonClass } from "@/components/ui/Button";
import type { CatalogCar } from "@/lib/cars";

const PLACEHOLDER = "/catalog-placeholder.svg";

export function CatalogCarCard({
  car,
  compared,
  onCompare,
}: {
  car: CatalogCar;
  compared: boolean;
  onCompare: () => void;
}) {
  const name = `${car.make} ${car.model}`;
  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-surface transition duration-500 ${
        compared
          ? "translate-y-4 border-line grayscale"
          : "border-line"
      }`}
    >
      <div className={`relative aspect-[16/10] ${compared ? "bg-subtle" : "bg-subtle"}`}>
        <PrivatePhoto
          src={car.coverUrl ?? PLACEHOLDER}
          alt={car.coverUrl ? name : ""}
          className={`h-full w-full ${car.coverUrl ? "object-cover" : "object-contain p-6"}`}
        />
      </div>
      <div className={`p-4 ${compared ? "text-muted" : "text-ink"}`}>
        <h2 className="font-display text-xl font-bold">{name}</h2>
        <p className="mt-1 text-sm text-muted">
          {car.year} · {car.carClass ?? "без класса"}
        </p>
        <button
          type="button"
          onClick={onCompare}
          className={buttonClass(compared ? "secondary" : "primary", "mt-4 w-full")}
        >
          {compared ? "В сравнении" : "Сравнить"}
        </button>
        <Link href={`/catalog/${car.id}`} className="mt-2 block text-center text-sm text-ink underline decoration-accent decoration-2 underline-offset-4">
          Открыть карточку
        </Link>
      </div>
    </article>
  );
}
