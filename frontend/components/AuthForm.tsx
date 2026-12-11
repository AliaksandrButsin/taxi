"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { getSupabase, signInExistingAccount } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { decodePesel, normalizeNip, peselHint } from "@/lib/pesel";
import { formatVatDate } from "@/lib/profile-api";
import {
  clearPendingRegistration,
  completeRegistration,
  previewCompany,
  savePendingRegistration,
  takePendingRegistration,
  type CompanyPreview,
  type PersonType,
  type RegistrationDraft,
} from "@/lib/register-api";

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [personType, setPersonType] = useState<PersonType>("INDIVIDUAL");
  const [pesel, setPesel] = useState("");
  const [noPesel, setNoPesel] = useState(false);
  const [nip, setNip] = useState("");
  const [company, setCompany] = useState<CompanyPreview | null>(null);
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [companyPending, setCompanyPending] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isLogin = mode === "login";
  const decoded = decodePesel(pesel);
  const normalizedNip = normalizeNip(nip);

  useEffect(() => {
    if (isLogin || personType !== "LEGAL_ENTITY" || !normalizedNip) {
      setCompany(null);
      const digits = nip.replace(/\D/g, "");
      setCompanyError(digits.length >= 10 ? "NIP некорректный" : null);
      setCompanyPending(false);
      return;
    }
    let ignore = false;
    setCompanyPending(true);
    setCompanyError(null);
    setConfirmed(false);
    previewCompany(normalizedNip)
      .then((preview) => {
        if (ignore) {
          return;
        }
        setCompany(preview);
        setCompanyError(preview.found ? null : "В белом списке VAT не найден");
      })
      .catch((reason: unknown) => {
        if (ignore) {
          return;
        }
        setCompany(null);
        setCompanyError(reason instanceof Error ? reason.message : "Белый список VAT не ответил");
      })
      .finally(() => {
        if (!ignore) {
          setCompanyPending(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [isLogin, nip, normalizedNip, personType]);

  function draft(): RegistrationDraft {
    return { personType, pesel, noPesel, nip, confirmed };
  }

  function formReady(): string | null {
    if (personType === "LEGAL_ENTITY") {
      if (!normalizedNip) {
        return "Нельзя завершить регистрацию юрлица без NIP";
      }
      if (!company || !company.found) {
        return companyError ?? "Подтяните данные компании по NIP";
      }
      if (!confirmed) {
        return "Подтвердите данные компании";
      }
      return null;
    }
    if (noPesel) {
      return null;
    }
    if (!decoded.ok) {
      return peselHint(decoded) ?? "Нельзя завершить регистрацию физлица без PESEL";
    }
    return null;
  }

  async function finish(token: string, registration: RegistrationDraft) {
    try {
      await completeRegistration(token, registration);
    } catch (reason: unknown) {
      const message = reason instanceof Error ? reason.message : "Не удалось завершить регистрацию";
      if (message !== "Профиль уже создан") {
        throw reason instanceof Error ? reason : new Error(message);
      }
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!isLogin) {
      const problem = formReady();
      if (problem) {
        setError(problem);
        return;
      }
    }
    setPending(true);
    const registration = draft();
    if (isLogin) {
      const signedIn = await signInExistingAccount(email, password);
      if (!signedIn.ok) {
        setPending(false);
        setError(signedIn.error);
        return;
      }
      const next = searchParams.get("next");
      const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/profile";
      window.location.assign(dest);
      return;
    }
    const client = await getSupabase();
    if (!client) {
      setPending(false);
      setError("Вход пока не подключён.");
      return;
    }
    const result = await client.auth.signUp({ email, password });
    if (result.error) {
      setPending(false);
      setError(result.error.message);
      return;
    }
    const token = result.data.session?.access_token ?? null;
    let createdProfile = false;
    try {
      if (!isLogin && token) {
        await finish(token, registration);
        createdProfile = true;
      } else if (!isLogin) {
        savePendingRegistration(registration);
        setPending(false);
        setError("Подтвердите почту и войдите. Профиль создастся при входе.");
        return;
      } else if (token) {
        const pendingRegistration = takePendingRegistration();
        if (pendingRegistration) {
          await finish(token, pendingRegistration);
          clearPendingRegistration();
          createdProfile = true;
        }
      }
    } catch (reason: unknown) {
      setPending(false);
      setError(reason instanceof Error ? reason.message : "Не удалось завершить регистрацию");
      return;
    }
    const next = searchParams.get("next");
    const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/profile";
    if (createdProfile) {
      window.location.assign(dest);
      return;
    }
    setPending(false);
    router.push(dest);
    router.refresh();
  }

  const inputClass =
    "mt-1 w-full rounded-xl border border-line bg-surface px-4 py-3 outline-none ring-accent focus:ring-2";

  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{isLogin ? "Вход" : "Регистрация"}</h1>
      <p className="mt-2 text-sm text-muted">
        {isLogin ? "Войдите по почте и паролю." : "Создайте аккаунт и первый профиль."}
      </p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        {isLogin ? null : (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Тип лица">
            <TypeButton
              active={personType === "INDIVIDUAL"}
              onClick={() => setPersonType("INDIVIDUAL")}
              label="Физическое лицо"
            />
            <TypeButton
              active={personType === "LEGAL_ENTITY"}
              onClick={() => setPersonType("LEGAL_ENTITY")}
              label="Юридическое лицо"
            />
          </div>
        )}
        <label className="block text-sm">
          Почта
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={inputClass}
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
            className={inputClass}
          />
        </label>
        {!isLogin && personType === "INDIVIDUAL" ? (
          <div className="space-y-3">
            <label className="block text-sm">
              PESEL
              <input
                inputMode="numeric"
                autoComplete="off"
                disabled={noPesel}
                required={!noPesel}
                value={noPesel ? "" : pesel}
                onChange={(event) => setPesel(event.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={noPesel}
                onChange={(event) => {
                  setNoPesel(event.target.checked);
                  if (event.target.checked) {
                    setPesel("");
                  }
                }}
              />
              Нет PESEL
            </label>
            {noPesel ? (
              <p className="text-sm leading-6 text-muted">
                Без PESEL доступен только просмотр. Роли водителя и арендодателя активировать нельзя.
              </p>
            ) : decoded.ok ? (
              <div className="rounded-xl border border-line bg-surface p-4 text-sm leading-6">
                <div>Дата рождения: {decoded.birthDate}</div>
                <div>Пол: {decoded.sex}</div>
              </div>
            ) : pesel.replace(/\D/g, "").length > 0 ? (
              <p className="text-sm text-ink">{peselHint(decoded)}</p>
            ) : null}
          </div>
        ) : null}
        {!isLogin && personType === "LEGAL_ENTITY" ? (
          <div className="space-y-3">
            <label className="block text-sm">
              NIP
              <input
                inputMode="numeric"
                autoComplete="off"
                required
                value={nip}
                onChange={(event) => setNip(event.target.value)}
                className={inputClass}
              />
            </label>
            {companyPending ? <p className="text-sm text-muted">Ищем компанию в белом списке…</p> : null}
            {companyError ? <p className="text-sm text-ink">{companyError}</p> : null}
            {company?.found ? (
              <div className="rounded-xl border border-line bg-surface p-4 text-sm leading-6">
                <div>Название: {company.name}</div>
                <div>Статус VAT: {company.status || "—"}</div>
                {company.workingAddress || company.address ? (
                  <div>Адрес: {company.workingAddress || company.address}</div>
                ) : null}
                {company.registrationDate ? (
                  <div>Дата регистрации: {formatVatDate(company.registrationDate)}</div>
                ) : null}
                <div>REGON: {company.regon || "—"}</div>
                <label className="mt-3 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                  Подтверждаю данные компании
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <Button type="submit" disabled={pending || companyPending}>
          {pending ? "Подождите…" : isLogin ? "Войти" : "Зарегистрироваться"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted">
        {isLogin ? (
          <Link href="/register" className="font-medium text-ink underline decoration-accent decoration-2 underline-offset-4">
            Нет аккаунта? Зарегистрируйтесь
          </Link>
        ) : (
          <Link href="/login" className="font-medium text-ink underline decoration-accent decoration-2 underline-offset-4">
            Уже есть аккаунт? Войдите
          </Link>
        )}
      </p>
    </main>
  );
}

function TypeButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`h-11 rounded-[10px] px-3 text-sm font-semibold ${active ? "bg-accent text-ink" : "bg-subtle text-ink"}`}
    >
      {label}
    </button>
  );
}
