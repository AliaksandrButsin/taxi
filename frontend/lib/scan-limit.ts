const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;

const attempts = new Map<string, number[]>();
const busy = new Set<string>();

export function tryStartScan(callerId: string, now = Date.now()): "ok" | "busy" | "limited" {
  if (busy.has(callerId)) return "busy";
  const recent = (attempts.get(callerId) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    attempts.set(callerId, recent);
    return "limited";
  }
  recent.push(now);
  attempts.set(callerId, recent);
  busy.add(callerId);
  if (attempts.size > 500) {
    const keys = Array.from(attempts.keys());
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      const times = attempts.get(key) ?? [];
      const kept = times.filter((time) => now - time < WINDOW_MS);
      if (kept.length === 0) attempts.delete(key);
      else attempts.set(key, kept);
    }
  }
  return "ok";
}

export function finishScan(callerId: string): void {
  busy.delete(callerId);
}
