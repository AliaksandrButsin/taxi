"use client";

import { sessionFromGrant, type StoredSession } from "@/lib/auth-session";

const STORAGE_KEY = "taxi-auth-session";

type Listener = (session: StoredSession | null) => void;

const listeners = new Set<Listener>();

function readSession(): StoredSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as StoredSession;
    return sessionFromGrant(parsed);
  } catch {
    return null;
  }
}

function writeSession(session: StoredSession | null) {
  if (typeof window === "undefined") {
    return;
  }
  if (session) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } else {
    window.localStorage.removeItem(STORAGE_KEY);
  }
  listeners.forEach((listener) => listener(session));
}

export function watchSession(listener: Listener): () => void {
  listener(readSession());
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function refreshSession(refreshToken: string): Promise<StoredSession | null> {
  const response = await fetch("/api/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => null)) as { session?: unknown } | null;
  const session =
    response.ok && payload && typeof payload.session === "object" && payload.session !== null
      ? sessionFromGrant(payload.session as StoredSession)
      : null;
  writeSession(session);
  return session;
}

export async function accessToken(): Promise<string | null> {
  const current = readSession();
  if (!current) {
    return null;
  }
  if (current.expires_at * 1000 > Date.now() + 30_000) {
    return current.access_token;
  }
  const next = await refreshSession(current.refresh_token).catch(() => null);
  return next?.access_token ?? null;
}

export async function signOut(): Promise<void> {
  const current = readSession();
  writeSession(null);
  if (!current) {
    return;
  }
  await fetch("/api/auth/logout", {
    method: "POST",
    headers: { Authorization: `Bearer ${current.access_token}` },
    cache: "no-store",
  }).catch(() => undefined);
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
  const payload = (await response.json().catch(() => null)) as { error?: unknown; session?: unknown } | null;
  const session =
    payload && typeof payload.session === "object" && payload.session !== null
      ? sessionFromGrant(payload.session as StoredSession)
      : null;
  if (!response.ok || !session) {
    const error = payload && typeof payload.error === "string" ? payload.error : "Не удалось войти.";
    return { ok: false, error };
  }
  try {
    writeSession(session);
  } catch {
    return { ok: false, error: "Не удалось сохранить вход." };
  }
  return { ok: true };
}

export async function signUpAccount(
  email: string,
  password: string,
): Promise<{ ok: true; accessToken: string | null; confirmEmail: boolean } | { ok: false; error: string }> {
  let response: Response;
  try {
    response = await fetch("/api/auth/signup", {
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
    confirmEmail?: unknown;
    session?: unknown;
  } | null;
  if (!response.ok || !payload) {
    const error = payload && typeof payload.error === "string" ? payload.error : "Не удалось войти.";
    return { ok: false, error };
  }
  const session =
    typeof payload.session === "object" && payload.session !== null
      ? sessionFromGrant(payload.session as StoredSession)
      : null;
  if (session) {
    try {
      writeSession(session);
    } catch {
      return { ok: false, error: "Не удалось сохранить вход." };
    }
  }
  return { ok: true, accessToken: session?.access_token ?? null, confirmEmail: payload.confirmEmail === true };
}
