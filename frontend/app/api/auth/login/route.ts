import { NextResponse } from "next/server";
import { PortalError } from "@/lib/server/errors";
import { clientSession, passwordGrant } from "@/lib/server/supabase-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) {
    return NextResponse.json({ error: "Введите почту и пароль." }, { status: 400 });
  }
  try {
    const session = clientSession(await passwordGrant(email, password));
    return NextResponse.json(
      {
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_in: session.expires_in,
          expires_at: session.expires_at,
          token_type: session.token_type,
          user: { id: session.user.id, email: session.user.email },
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof PortalError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Не удалось войти." }, { status: 500 });
  }
}
