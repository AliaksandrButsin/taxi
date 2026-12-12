import { isJwt } from "@/lib/auth-session";
import { supabaseServerConfig } from "@/lib/server/supabase-env";

export type Viewer = { id: string; email: string | null };

/** Signed-in Supabase user. The anon key stays on the server. */
export async function viewerFrom(request: Request): Promise<Viewer | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!isJwt(token)) {
    return null;
  }
  const config = supabaseServerConfig();
  if (!config) {
    return null;
  }
  let response: Response;
  try {
    response = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.anonKey, Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  } catch {
    return null;
  }
  if (!response.ok) {
    return null;
  }
  const user = (await response.json().catch(() => null)) as { id?: unknown; email?: unknown } | null;
  if (!user || typeof user.id !== "string") {
    return null;
  }
  return { id: user.id, email: typeof user.email === "string" ? user.email : null };
}
