import { NextResponse } from "next/server";
import { supabasePublicConfig } from "@/lib/supabase-public";

export const dynamic = "force-dynamic";

function authMessage(payload: unknown, status: number): string {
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
  if (status === 400 || status === 401 || text.includes("invalid login") || text.includes("invalid_grant")) {
    return "Неверная почта или пароль.";
  }
  return "Не удалось войти.";
}

export async function POST(request: Request) {
  const config = supabasePublicConfig();
  if (!config) {
    return NextResponse.json({ error: "Вход пока не подключён." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) {
    return NextResponse.json({ error: "Введите почту и пароль." }, { status: 400 });
  }

  let response: Response;
  try {
    response = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ error: "Не удалось связаться с сервисом входа." }, { status: 502 });
  }

  const payload = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    refresh_token?: unknown;
  } | null;
  if (!response.ok || !payload || typeof payload.access_token !== "string" || typeof payload.refresh_token !== "string") {
    return NextResponse.json({ error: authMessage(payload, response.status) }, { status: response.ok ? 502 : response.status });
  }

  return NextResponse.json(
    {
      url: config.url,
      anonKey: config.anonKey,
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
