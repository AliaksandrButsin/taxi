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
