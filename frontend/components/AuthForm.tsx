"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isLogin = mode === "login";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const result = isLogin
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    setPending(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">
        {isLogin ? "Вход" : "Регистрация"}
      </h1>
      <p className="mt-2 text-sm text-stone-600">
        {isLogin
          ? "Войдите по почте и паролю."
          : "Создайте аккаунт по почте и паролю."}
      </p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <label className="block text-sm">
          Почта
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 outline-none ring-amber-700 focus:ring-2"
          />
        </label>
        <label className="block text-sm">
          Пароль
          <input
            type="password"
            required
            minLength={6}
            autoComplete={isLogin ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 outline-none ring-amber-700 focus:ring-2"
          />
        </label>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          {pending ? "Подождите…" : isLogin ? "Войти" : "Зарегистрироваться"}
        </button>
      </form>
      <p className="mt-6 text-sm text-stone-600">
        {isLogin ? (
          <Link href="/register" className="text-amber-800 hover:underline">
            Нет аккаунта? Зарегистрируйтесь
          </Link>
        ) : (
          <Link href="/login" className="text-amber-800 hover:underline">
            Уже есть аккаунт? Войдите
          </Link>
        )}
      </p>
    </main>
  );
}
