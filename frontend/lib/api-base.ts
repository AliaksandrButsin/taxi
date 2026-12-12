/**
 * База API автомобилей.
 * Пустая строка — тот же хост, где открыт сайт. Отдельный процесс на :4000 на хостинге не запущен.
 */
export function carsApiBase(): string {
  const configured =
    process.env.NEXT_PUBLIC_CATALOG_API_BASE ??
    process.env.NEXT_PUBLIC_CARS_API_BASE ??
    "";
  return configured.replace(/\/$/, "");
}

export function carsApiUrl(path: string): string {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${carsApiBase()}${suffix}`;
}
