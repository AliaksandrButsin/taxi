"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { OfficeHeader } from "@/components/OfficeNav";
import { buttonClass } from "@/components/ui/Button";
import { useWorkspace } from "@/components/WorkspaceContext";
import { getProfile, type ProfileCar } from "@/lib/profile-api";

export default function OfficeCarsPage() {
  const router = useRouter();
  const { accessToken, workspace, status } = useWorkspace();
  const [cars, setCars] = useState<readonly ProfileCar[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (status === "anonymous") {
      router.replace("/login?next=/profile/cars");
    }
  }, [router, status]);

  useEffect(() => {
    if (!accessToken) {
      return;
    }
    let ignore = false;
    getProfile(accessToken)
      .then((profile) => {
        if (!ignore) {
          setCars(profile.cars);
          setError(null);
          setReady(true);
        }
      })
      .catch((reason: unknown) => {
        if (!ignore) {
          setError(reason instanceof Error ? reason.message : "Не удалось загрузить автомобили");
          setReady(true);
        }
      });
    return () => {
      ignore = true;
    };
  }, [accessToken]);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <OfficeHeader title="Автомобили" />
      <Link href="/add-car" className={`${buttonClass()} mt-6`}>
        Добавить авто
      </Link>
      <p className="mt-6 max-w-2xl text-sm leading-6 text-muted">
        Машины профиля {workspace ? `«${workspace.profile.name}»` : "текущего пользователя"}.
      </p>
      {!ready ? <p className="mt-6 text-sm text-muted">Загрузка автомобилей…</p> : null}
      {error ? <p className="mt-6 text-sm text-ink">{error}</p> : null}
      {ready && !error && cars.length === 0 ? (
        <p className="mt-6 text-sm text-muted">Пока нет автомобилей. Добавьте первую машину.</p>
      ) : null}
      {ready && !error && cars.length > 0 ? (
        <ul className="mt-6 space-y-3">
          {cars.map((car) => (
            <li key={car.id} className="rounded-card border border-line bg-surface p-5">
              <h2 className="text-lg font-semibold">
                {car.make} {car.model}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {car.year}
                {car.registrationNumber ? ` · ${car.registrationNumber}` : ""}
                {car.carClass ? ` · ${car.carClass}` : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  );
}
