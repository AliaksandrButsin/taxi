"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { authStorageKey, isJwt, sessionFromGrant, type StoredSession } from "@/lib/auth-session";

type PublicConfig =
  | { configured: false }
  | { configured: true; url: string; anonKey: string };

let pending: Promise<SupabaseClient | null> | null = null;

/** Не отправляет ключ `sb_publishable_…` как Bearer: шлюз считает это битым JWT. */
const portalFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  const authorization = headers.get("Authorization");
  if (authorization) {
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!isJwt(token)) {
      headers.delete("Authorization");
    }
  }
  return fetch(input, { ...init, headers });
};

export function createPortalClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    global: { fetch: portalFetch },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
}

async function loadSupabase(): Promise<SupabaseClient | null> {
  try {
    const response = await fetch("/api/supabase-public", { cache: "no-store" });
    if (!response.ok) {
      return null;
    }
    const config = (await response.json()) as PublicConfig;
    if (!config.configured || !config.url || !config.anonKey) {
      return null;
    }
    return createPortalClient(config.url, config.anonKey);
  } catch {
    return null;
  }
}

/** Клиент браузера. null, пока на сервере нет SUPABASE_URL и SUPABASE_ANON_KEY. */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!pending) {
    pending = loadSupabase();
  }
  return pending;
}

export function rememberSupabase(client: SupabaseClient): void {
  pending = Promise.resolve(client);
}

export async function signInExistingAccount(
  email: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let response: Response;
  try {
    response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "Не удалось связаться с сервисом входа." };
  }
  const payload = (await response.json().catch(() => null)) as {
    error?: unknown;
    url?: unknown;
    anonKey?: unknown;
    session?: unknown;
  } | null;
  const session =
    payload && typeof payload.session === "object" && payload.session !== null
      ? sessionFromGrant(payload.session as StoredSession)
      : null;
  if (!response.ok || !payload || typeof payload.url !== "string" || typeof payload.anonKey !== "string" || !session) {
    const error = payload && typeof payload.error === "string" ? payload.error : "Не удалось войти.";
    return { ok: false, error };
  }
  try {
    window.localStorage.setItem(authStorageKey(payload.url), JSON.stringify(session));
  } catch {
    return { ok: false, error: "Не удалось сохранить вход." };
  }
  rememberSupabase(createPortalClient(payload.url, payload.anonKey));
  return { ok: true };
}
