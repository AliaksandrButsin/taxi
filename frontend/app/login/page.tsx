import { Suspense } from "react";
import AuthForm from "@/components/AuthForm";

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-md px-6 py-16 text-sm text-muted">Открываем вход…</main>}>
      <AuthForm mode="login" />
    </Suspense>
  );
}
