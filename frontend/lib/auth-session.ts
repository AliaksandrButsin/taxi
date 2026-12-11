/** Сессия, которую браузер кладёт в localStorage без второго запроса в Supabase. */

export type StoredSession = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: number;
  token_type: "bearer";
  user: Record<string, unknown>;
};

type GrantPayload = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  expires_at?: unknown;
  user?: unknown;
};

/** Три части через точку. Новый ключ `sb_publishable_…` ключом JWT не является. */
export function isJwt(value: string): boolean {
  const parts = value.split(".");
  return (
    parts.length === 3 &&
    parts.every((part) => part.length > 0 && /^[A-Za-z0-9_-]+={0,2}$/.test(part))
  );
}

/**
 * Ключ API всегда уходит в `apikey`.
 * `Authorization: Bearer` только для старого JWT-ключа: иначе шлюз отвечает Invalid JWT.
 */
export function supabaseAuthHeaders(anonKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: anonKey,
    "Content-Type": "application/json",
  };
  if (isJwt(anonKey)) {
    headers.Authorization = `Bearer ${anonKey}`;
  }
  return headers;
}

/** Тот же ключ, что считает @supabase/supabase-js 2.49 для localStorage. */
export function authStorageKey(supabaseUrl: string): string {
  const parsed = new URL(supabaseUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("bad supabase url");
  }
  const ref = new URL(`${parsed.origin}/auth/v1`).hostname.split(".")[0] || "auth";
  return `sb-${ref}-auth-token`;
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

export function sessionFromGrant(payload: GrantPayload, nowSeconds = Math.round(Date.now() / 1000)): StoredSession | null {
  if (typeof payload.access_token !== "string" || payload.access_token.length === 0) {
    return null;
  }
  if (typeof payload.refresh_token !== "string" || payload.refresh_token.length === 0) {
    return null;
  }
  if (typeof payload.user !== "object" || payload.user === null) {
    return null;
  }
  const expiresIn = numberValue(payload.expires_in) ?? 3600;
  const expiresAt = numberValue(payload.expires_at) ?? nowSeconds + expiresIn;
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_in: expiresIn,
    expires_at: expiresAt,
    token_type: "bearer",
    user: payload.user as Record<string, unknown>,
  };
}
