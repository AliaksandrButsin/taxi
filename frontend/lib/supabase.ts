import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anonKey);

// Публичные настройки. Без них каталог открывается, а вход остаётся выключенным.
export const supabase = createClient(
  url || "http://127.0.0.1:54321",
  anonKey || "public-anon-not-configured",
);
