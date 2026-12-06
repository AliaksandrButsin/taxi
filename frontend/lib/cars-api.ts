const CARS_API_BASE = (
  process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000"
).replace(/\/$/, "");

export type CreatedCar = {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  ownerName: string;
  registrationCertificatePhoto: string;
  ownerPassportPhoto: string;
  photoFront: string | null;
};

export async function createCar(token: string, form: FormData): Promise<CreatedCar> {
  let response: Response;
  try {
    response = await fetch(`${CARS_API_BASE}/api/cars`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  } catch {
    throw new Error("Не удалось связаться с сервером автомобилей");
  }
  const payload = (await response.json().catch(() => null)) as
    | (CreatedCar & { error?: string })
    | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? "Не удалось сохранить автомобиль");
  }
  if (!payload || typeof payload.id !== "string") {
    throw new Error("Сервер не вернул автомобиль");
  }
  return payload;
}
