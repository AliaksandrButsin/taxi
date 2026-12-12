import { sessionFromGrant, supabaseAuthHeaders, type StoredSession } from "@/lib/auth-session";
import { PortalError } from "@/lib/server/errors";
import { supabaseServerConfig } from "@/lib/server/supabase-env";

function configOrThrow() {
  const config = supabaseServerConfig();
  if (!config) {
    throw new PortalError("Вход пока не подключён.", 503);
  }
  return config;
}

export function clientSession(session: StoredSession) {
  const id = session.user.id;
  const email = session.user.email;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in,
    expires_at: session.expires_at,
    token_type: session.token_type,
    user: {
      id: typeof id === "string" ? id : "",
      email: typeof email === "string" ? email : null,
    },
  };
}

async function tokenGrant(url: string, body: Record<string, string>): Promise<StoredSession> {
  const config = configOrThrow();
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: supabaseAuthHeaders(config.anonKey),
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new PortalError("Не удалось связаться с сервисом входа.", 502);
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const session = response.ok && payload ? sessionFromGrant(payload) : null;
  if (!session) {
    throw new PortalError(authMessage(payload, response.status), response.ok ? 502 : response.status);
  }
  return session;
}

export function authMessage(payload: unknown, status: number): string {
  const record = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
  const code = typeof record.error_code === "string" ? record.error_code : "";
  const error = typeof record.error === "string" ? record.error : "";
  const description =
    typeof record.error_description === "string"
      ? record.error_description
      : typeof record.msg === "string"
        ? record.msg
        : typeof record.message === "string"
          ? record.message
          : "";
  const text = `${code} ${error} ${description}`.toLowerCase();
  if (text.includes("email not confirmed") || text.includes("email_not_confirmed")) {
    return "Подтвердите почту, затем войдите.";
  }
  if (text.includes("already") || text.includes("registered") || text.includes("exists")) {
    return "Такая почта уже зарегистрирована. Войдите.";
  }
  if (status === 400 || status === 401 || text.includes("invalid login") || text.includes("invalid_grant")) {
    return "Неверная почта или пароль.";
  }
  return "Не удалось войти.";
}

export async function passwordGrant(email: string, password: string): Promise<StoredSession> {
  const config = configOrThrow();
  return tokenGrant(`${config.url}/auth/v1/token?grant_type=password`, { email, password });
}

export async function refreshGrant(refreshToken: string): Promise<StoredSession> {
  const config = configOrThrow();
  return tokenGrant(`${config.url}/auth/v1/token?grant_type=refresh_token`, { refresh_token: refreshToken });
}

export async function signUpGrant(
  email: string,
  password: string,
): Promise<{ session: StoredSession | null; confirmEmail: boolean }> {
  const config = configOrThrow();
  let response: Response;
  try {
    response = await fetch(`${config.url}/auth/v1/signup`, {
      method: "POST",
      headers: supabaseAuthHeaders(config.anonKey),
      body: JSON.stringify({ email, password }),
      cache: "no-store",
    });
  } catch {
    throw new PortalError("Не удалось связаться с сервисом входа.", 502);
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !payload) {
    throw new PortalError(authMessage(payload, response.status), response.ok ? 502 : response.status);
  }
  const session = sessionFromGrant(payload);
  return { session, confirmEmail: session === null };
}

export async function logoutGrant(accessToken: string): Promise<void> {
  const config = supabaseServerConfig();
  if (!config || !accessToken) {
    return;
  }
  await fetch(`${config.url}/auth/v1/logout`, {
    method: "POST",
    headers: { ...supabaseAuthHeaders(config.anonKey), Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  }).catch(() => undefined);
}
