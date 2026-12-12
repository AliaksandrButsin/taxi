import { NextResponse } from "next/server";
import { PortalError } from "@/lib/server/errors";
import { clientSession, signUpGrant } from "@/lib/server/supabase-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) {
    return NextResponse.json({ error: "Введите почту и пароль." }, { status: 400 });
  }
  try {
    const result = await signUpGrant(email, password);
    return NextResponse.json(
      {
        session: result.session ? clientSession(result.session) : null,
        confirmEmail: result.confirmEmail,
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
