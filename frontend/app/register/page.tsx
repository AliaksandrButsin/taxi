import { Suspense } from "react";
import AuthForm from "@/components/AuthForm";

export default function RegisterPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-md px-6 py-16 text-sm text-muted">Открываем регистрацию…</main>}>
      <AuthForm mode="register" />
    </Suspense>
  );
}
