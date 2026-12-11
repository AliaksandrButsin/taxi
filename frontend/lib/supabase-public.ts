/** Серверные имена. NEXT_PUBLIC_ хост не принимает. */

function setting(name: "SUPABASE_URL" | "SUPABASE_ANON_KEY"): string {
  const raw = process.env[name]?.trim() ?? "";
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

export function supabasePublicConfig(): { url: string; anonKey: string } | null {
  const url = setting("SUPABASE_URL").replace(/\/$/, "");
  const anonKey = setting("SUPABASE_ANON_KEY");
  if (!url || !anonKey) {
    return null;
  }
  return { url, anonKey };
}
