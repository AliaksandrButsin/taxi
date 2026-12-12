import { PortalError } from "@/lib/server/errors";

const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number): void {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= max) {
    throw new PortalError("Слишком много запросов. Подождите немного.", 429);
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    const oldest = buckets.keys().next().value;
    if (oldest !== undefined) {
      buckets.delete(oldest);
    }
  }
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return forwarded.slice(0, 80) || "local";
}
