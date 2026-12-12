import { NextResponse } from "next/server";
import { portalJson, requireViewer } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/limit";
import {
  PortalError,
  addSourcePhotos,
  processCarPhotos,
  readProfile,
  readVerification,
  removeOwnedCar,
  removeSourcePhoto,
  updateOwnedCar,
} from "@/lib/server/portal";

export const dynamic = "force-dynamic";

type Context = { params: { path?: string[] } };

function photoDisabled() {
  throw new PortalError("Обработка фото требует XAI_API_KEY.", 503);
}

async function handle(request: Request, path: string[]) {
  const viewer = await requireViewer(request);
  if (path.length === 0 && request.method === "GET") {
    return NextResponse.json(await readProfile(viewer));
  }
  if (path[0] === "verification" && request.method === "GET") {
    const profileId = new URL(request.url).searchParams.get("profileId") ?? "";
    return NextResponse.json(await readVerification(viewer, profileId));
  }
  if (path[0] === "verification") {
    throw new PortalError("Сканирование документа отключено.", 501);
  }
  if (path[0] === "cars" && path.length === 2 && request.method === "DELETE") {
    return NextResponse.json(await removeOwnedCar(viewer, path[1]));
  }
  if (path[0] === "cars" && path.length === 2 && request.method === "PATCH") {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const profile = await updateOwnedCar(viewer, path[1], body ?? {});
    const car = profile.cars.find((item) => item.id === path[1]);
    return NextResponse.json(car ?? profile);
  }
  if (path[0] === "cars" && path[2] === "sources" && path.length === 3 && request.method === "POST") {
    return NextResponse.json(await addSourcePhotos(viewer, path[1], await request.formData()));
  }
  if (path[0] === "cars" && path[2] === "sources" && path.length === 4 && request.method === "DELETE") {
    return NextResponse.json(await removeSourcePhoto(viewer, path[1], path[3]));
  }
  if (
    path[0] === "cars" &&
    path.length === 3 &&
    request.method === "POST" &&
    (path[2] === "catalog-photos" || path[2] === "minimal-photos" || path[2] === "studio-photos")
  ) {
    const kind = path[2] === "catalog-photos" ? "catalog" : path[2] === "minimal-photos" ? "minimal" : "studio";
    rateLimit(`photos:${viewer.id}`, 8, 10 * 60 * 1000);
    return NextResponse.json(await processCarPhotos(viewer, path[1], kind));
  }
  if (path[0] === "cars") {
    photoDisabled();
  }
  throw new PortalError("Не найдено", 404);
}

async function dispatch(request: Request, context: Context) {
  try {
    return await handle(request, context.params.path ?? []);
  } catch (error) {
    return portalJson(error, "Не удалось открыть кабинет");
  }
}

export const GET = dispatch;
export const PATCH = dispatch;
export const DELETE = dispatch;
export const POST = dispatch;
