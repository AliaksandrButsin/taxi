"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type PublicConfig =
  | { configured: false }
  | { configured: true; url: string; anonKey: string };

let pending: Promise<SupabaseClient | null> | null = null;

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
    return createClient(config.url, config.anonKey);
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
    accessToken?: unknown;
    refreshToken?: unknown;
  } | null;
  if (
    !response.ok ||
    !payload ||
    typeof payload.url !== "string" ||
    typeof payload.anonKey !== "string" ||
    typeof payload.accessToken !== "string" ||
    typeof payload.refreshToken !== "string"
  ) {
    const error = payload && typeof payload.error === "string" ? payload.error : "Не удалось войти.";
    return { ok: false, error };
  }
  const client = createClient(payload.url, payload.anonKey);
  const { error } = await client.auth.setSession({
    access_token: payload.accessToken,
    refresh_token: payload.refreshToken,
  });
  if (error) {
    return { ok: false, error: "Не удалось сохранить вход." };
  }
  rememberSupabase(client);
  return { ok: true };
}
