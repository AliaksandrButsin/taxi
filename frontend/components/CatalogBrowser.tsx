"use client";

import { useEffect, useMemo, useState } from "react";
import { CatalogCarCard } from "@/components/CatalogCarCard";
import { getCatalogCars } from "@/lib/catalog-api";
import { listCatalogCars, type CatalogCar } from "@/lib/cars";

type LoadState = "loading" | "ready" | "error";
type GroupId = "year" | "class" | "make" | "use" | "body";

type FilterGroup = {
  id: GroupId;
  title: string;
  options: { id: string; label: string }[];
};

const CLASS_RANK: Record<string, number> = {
  эконом: 1,
  регуляр: 2,
  первый: 3,
};

const YEAR_SPAN = 5;

function yearBucket(year: number): string {
  return String(Math.floor(year / YEAR_SPAN) * YEAR_SPAN);
}

function yearLabel(years: number[]): string {
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? String(min) : `${min}–${max}`;
}

function valueOf(car: CatalogCar, group: GroupId): string | null {
  if (group === "year") {
    return yearBucket(car.year);
  }
  if (group === "class") {
    return car.carClass;
  }
  if (group === "make") {
    return car.make.trim() || null;
  }
  if (group === "use") {
    return car.vehicleUse?.trim() || null;
  }
  return car.vehicleType?.trim() || null;
}

function groupsFrom(cars: CatalogCar[]): FilterGroup[] {
  const yearMembers = new Map<string, number[]>();
  const classes = new Set<string>();
  const makes = new Set<string>();
  const uses = new Set<string>();
  const bodies = new Set<string>();
  for (const car of cars) {
    const bucket = yearBucket(car.year);
    const members = yearMembers.get(bucket) ?? [];
    if (!members.includes(car.year)) {
      members.push(car.year);
    }
    yearMembers.set(bucket, members);
    if (car.carClass) {
      classes.add(car.carClass);
    }
    if (car.make.trim()) {
      makes.add(car.make.trim());
    }
    if (car.vehicleUse?.trim()) {
      uses.add(car.vehicleUse.trim());
    }
    if (car.vehicleType?.trim()) {
      bodies.add(car.vehicleType.trim());
    }
  }
  const groups: FilterGroup[] = [];
  const years = Array.from(yearMembers.entries()).sort((left, right) => Number(left[0]) - Number(right[0]));
  if (years.length > 0) {
    groups.push({
      id: "year",
      title: "Год",
      options: years.map(([id, members]) => ({ id, label: yearLabel(members) })),
    });
  }
  if (classes.size > 0) {
    groups.push({
      id: "class",
      title: "Класс",
      options: Array.from(classes).sort().map((id) => ({ id, label: id })),
    });
  }
  if (makes.size > 0) {
    groups.push({
      id: "make",
      title: "Марка",
      options: Array.from(makes).sort((left, right) => left.localeCompare(right, "ru")).map((id) => ({ id, label: id })),
    });
  }
  if (bodies.size > 0) {
    groups.push({
      id: "body",
      title: "Тип",
      options: Array.from(bodies).sort((left, right) => left.localeCompare(right, "ru")).map((id) => ({ id, label: id })),
    });
  }
  if (uses.size > 0) {
    groups.push({
      id: "use",
      title: "Назначение",
      options: Array.from(uses).sort((left, right) => left.localeCompare(right, "ru")).map((id) => ({ id, label: id })),
    });
  }
  return groups;
}

function matches(car: CatalogCar, selected: Partial<Record<GroupId, string[]>>): boolean {
  for (const group of Object.keys(selected) as GroupId[]) {
    const chosen = selected[group] ?? [];
    if (chosen.length === 0) {
      continue;
    }
    const value = valueOf(car, group);
    if (!value || !chosen.includes(value)) {
      return false;
    }
  }
  return true;
}

type CompareRow = {
  label: string;
  values: string[];
  best: boolean[];
  same: boolean;
};

function compareRows(cars: CatalogCar[]): CompareRow[] {
  const highlight = cars.length > 2;
  const rows: Array<{ label: string; values: string[]; score: (value: string) => number | null }> = [
    {
      label: "Год",
      values: cars.map((car) => String(car.year)),
      score: (value) => Number(value),
    },
    {
      label: "Класс",
      values: cars.map((car) => car.carClass ?? "без класса"),
      score: (value) => CLASS_RANK[value] ?? null,
    },
    {
      label: "Марка",
      values: cars.map((car) => car.make),
      score: () => null,
    },
    {
      label: "Модель",
      values: cars.map((car) => car.model),
      score: () => null,
    },
    {
      label: "Тип",
      values: cars.map((car) => car.vehicleType?.trim() || "не указан"),
      score: () => null,
    },
    {
      label: "Назначение",
      values: cars.map((car) => car.vehicleUse?.trim() || "не указано"),
      score: () => null,
    },
    {
      label: "Осмотр",
      values: cars.map((car) => (car.certificate.startsWith("Осмотр пройден") ? "пройден" : "ожидает")),
      score: (value) => (value === "пройден" ? 1 : 0),
    },
    {
      label: "Отзывы",
      values: cars.map((car) => String(car.reviewCount)),
      score: (value) => Number(value),
    },
  ];
  return rows
    .filter((row) => row.values.some((value) => value !== "не указан" && value !== "не указано"))
    .map((row) => {
    const same = row.values.every((value) => value === row.values[0]);
    const scores = row.values.map((value) => row.score(value));
    const known = scores.filter((score): score is number => score !== null);
    const bestScore = known.length > 0 ? Math.max(...known) : null;
    const best =
      highlight && bestScore !== null && !same
        ? scores.map((score) => score === bestScore)
        : row.values.map(() => false);
    return { label: row.label, values: row.values, best, same };
  });
}

export default function CatalogBrowser() {
  const [cars, setCars] = useState<CatalogCar[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [usingExamples, setUsingExamples] = useState(false);
  const [selected, setSelected] = useState<Partial<Record<GroupId, string[]>>>({});
  const [comparedIds, setComparedIds] = useState<string[]>([]);
  const [hideSame, setHideSame] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCatalogCars()
      .then((loaded) => {
        if (!cancelled) {
          if (loaded.length > 0) {
            setCars(loaded);
            setUsingExamples(false);
          } else {
            setCars(listCatalogCars());
            setUsingExamples(true);
          }
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const groups = useMemo(() => groupsFrom(cars), [cars]);
  const visible = useMemo(() => cars.filter((car) => matches(car, selected)), [cars, selected]);
  const compared = comparedIds.flatMap((id) => {
    const car = cars.find((item) => item.id === id);
    return car ? [car] : [];
  });
  const rows = useMemo(() => compareRows(compared).filter((row) => !(hideSame && row.same)), [compared, hideSame]);
  const filtersOn = Object.values(selected).some((items) => items && items.length > 0);

  function toggleFilter(group: GroupId, optionId: string) {
    setSelected((current) => {
      const chosen = current[group] ?? [];
      const next = chosen.includes(optionId) ? chosen.filter((item) => item !== optionId) : [...chosen, optionId];
      return { ...current, [group]: next };
    });
  }

  function toggleCompare(id: string) {
    setComparedIds((current) => {
      if (current.includes(id)) {
        return current.filter((item) => item !== id);
      }
      if (current.length >= 4) {
        return current;
      }
      return [...current, id];
    });
  }

  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
      <aside className="w-full shrink-0 lg:sticky lg:top-4 lg:w-56">
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">Фильтры</h2>
            {filtersOn ? (
              <button type="button" className="text-sm text-muted underline" onClick={() => setSelected({})}>
                Сбросить
              </button>
            ) : null}
          </div>
          {groups.length === 0 ? <p className="mt-4 text-sm text-muted">В каталоге пока нет параметров.</p> : null}
          <div className="mt-4 space-y-5">
            {groups.map((group) => (
              <div key={group.id}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{group.title}</h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {group.options.map((option) => {
                    const active = (selected[group.id] ?? []).includes(option.id);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleFilter(group.id, option.id)}
                        className={`rounded-[10px] px-3 py-1.5 text-sm ${
                          active ? "bg-accent font-semibold text-ink" : "bg-subtle text-ink"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {status === "loading" ? <p className="text-sm text-muted">Загрузка каталога…</p> : null}
        {usingExamples ? (
          <p className="mb-4 rounded-card border border-dashed border-line bg-surface p-4 text-sm text-muted">
            В базе пока нет автомобилей. Ниже примеры, чтобы проверить фильтры и сравнение.
          </p>
        ) : null}
        {status === "error" ? (
          <p className="rounded-card border border-dashed border-line bg-surface p-6 text-sm text-muted">
            Не удалось получить автомобили с /api/cars.
          </p>
        ) : null}
        {status === "ready" && visible.length === 0 ? (
          <p className="rounded-card border border-dashed border-line bg-surface p-6 text-sm text-muted">
            По выбранным фильтрам машин нет.
          </p>
        ) : null}
        {status === "ready" && visible.length > 0 ? (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((car) => (
              <li key={car.id}>
                <CatalogCarCard
                  car={car}
                  compared={comparedIds.includes(car.id)}
                  onCompare={() => toggleCompare(car.id)}
                />
              </li>
            ))}
          </ul>
        ) : null}

        <section className="mt-8 rounded-card border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Сравнение</h2>
            {compared.length > 1 ? (
              <button
                type="button"
                aria-pressed={hideSame}
                onClick={() => setHideSame((value) => !value)}
                className={`rounded-[10px] px-3 py-1.5 text-sm font-semibold ${
                  hideSame ? "bg-accent text-ink" : "bg-subtle text-ink"
                }`}
              >
                Только различия
              </button>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted">Выбрано {compared.length} из 4.</p>
          {compared.length < 2 ? (
            <p className="mt-3 text-sm text-muted">Отметьте минимум две машины, чтобы сравнить параметры.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[32rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <th className="py-2 pr-3 font-medium text-muted">Параметр</th>
                    {compared.map((car) => (
                      <th key={car.id} className="px-3 py-2 font-semibold text-ink">
                        {car.make} {car.model}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.label} className="border-b border-line">
                      <th className="py-2 pr-3 text-left font-medium text-muted">{row.label}</th>
                      {row.values.map((value, index) => (
                        <td
                          key={`${row.label}-${compared[index]?.id}`}
                          className={`px-3 py-2 ${row.best[index] ? "bg-success-bg font-semibold text-success-text" : "text-ink"}`}
                        >
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
