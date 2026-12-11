"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import UploadPill from "@/components/ui/UploadPill";
import {
  getVerification,
  recognizeVerification,
  submitVerificationForm,
  type VerificationFact,
  type VerificationStatus,
  type VerificationView,
} from "@/lib/profile-api";
import { useWorkspace } from "@/components/WorkspaceContext";
import VerificationMark, { markStatus } from "@/components/VerificationMark";
import { IDENTITY_CARD_ROWS, IDENTITY_CARD_SOURCE } from "@/lib/identity-card";
import { RESIDENCE_ROWS } from "@/lib/residence-card";

const EDITABLE = new Set([
  "givenNames",
  "surname",
  "birthDate",
  "documentNumber",
  "expiresAt",
  "pesel",
  "companyName",
  "nip",
  "representativeName",
  "representativeRole",
]);

const SOURCE_LABEL: Record<VerificationFact["source"], string> = {
  PASSPORT: "Паспорт",
  ID_CARD: "ID",
  COMPANY_DOCUMENT: "Документ компании",
  MANUAL: "Ручной ввод",
  REGISTRATION: "Регистрация",
  RESIDENCE_PERMIT: "Временное разрешение",
  IDENTITY_CARD: "удостоверение личности или ID",
};

const FACT_STATUS: Record<VerificationFact["status"], string> = {
  DRAFT: "Черновик",
  PENDING: "На проверке",
  CONFIRMED: "Подтверждено",
  REJECTED: "Отклонено",
};

const inputClass =
  "mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none ring-accent focus:ring-2";

function clockText(elapsedMs: number): string {
  const totalSeconds = Math.floor(elapsedMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes} мин ${seconds.toString().padStart(2, "0")} с`;
}

function ScanSpinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.35" />
      <path d="M14 8a6 6 0 0 0-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function StatusBadge({ status }: { status: VerificationStatus }) {
  if (status === "VERIFIED") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-success-bg px-3 py-1 text-sm font-semibold text-success-text">
        <span aria-hidden="true">✓</span>
        Подтверждено
      </span>
    );
  }
  if (status === "PENDING") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-[#FFF6CC] px-3 py-1 text-sm font-semibold text-ink">
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#E0A800]" />
        На проверке
      </span>
    );
  }
  if (status === "REJECTED") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1 text-sm font-semibold text-red-700">
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-red-600" />
        Отклонено
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-subtle px-3 py-1 text-sm font-semibold text-muted">
      Не пройдена
    </span>
  );
}

export default function VerificationOffice({ onUpdated }: { onUpdated: () => void }) {
  const { accessToken, workspace, status: workspaceStatus, error: workspaceError } = useWorkspace();
  const [view, setView] = useState<VerificationView | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<File[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const scanAbort = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"read" | "submit" | null>(null);
  const [scanLines, setScanLines] = useState<string[]>([]);
  const [scanClock, setScanClock] = useState(0);
  const clockTimer = useRef<number | null>(null);
  const clockStarted = useRef(0);

  useEffect(() => {
    if (!accessToken || !workspace) {
      setPending(null);
      return;
    }
    let ignore = false;
    getVerification(accessToken, workspace.id)
      .then((loaded) => {
        if (ignore) {
          return;
        }
        setView(loaded);
        setFields(Object.fromEntries(loaded.facts.map((fact) => [fact.field, fact.value])));
        setConfirmed(false);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!ignore) {
          setError(reason instanceof Error ? reason.message : "Не удалось открыть верификацию");
        }
      })
      .finally(() => {
        if (!ignore) {
          setPending(null);
        }
      });
    return () => {
      ignore = true;
    };
  }, [accessToken, workspace]);

  useEffect(() => {
    return () => {
      if (clockTimer.current !== null) {
        window.clearInterval(clockTimer.current);
      }
    };
  }, []);

  if (!workspace) {
    return (
      <section className="mt-10 rounded-card border border-line bg-surface p-5">
        <h2 className="text-2xl font-semibold">Верификация</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {workspaceStatus === "loading"
            ? "Открываем верификацию…"
            : workspaceError ?? "Профиль ещё не открыт. Обновите страницу."}
        </p>
      </section>
    );
  }

  const profileId = workspace.id;
  const individual = workspace.profile.type === "INDIVIDUAL";
  const documentClass = view?.documentClass ?? "";
  const residence = documentClass === "residence" || (view?.facts ?? []).some((fact) => fact.source === "RESIDENCE_PERMIT");
  const identityCard = documentClass === "identity_card" || (view?.facts ?? []).some((fact) => fact.source === "IDENTITY_CARD");
  const structured = residence || identityCard;
  const templateRows = residence ? RESIDENCE_ROWS : IDENTITY_CARD_ROWS;
  const templateSource = residence ? "Временное разрешение" : IDENTITY_CARD_SOURCE;
  const editable = (view?.facts ?? []).filter((fact) => EDITABLE.has(fact.field) && !structured);

  function stopClock() {
    if (clockTimer.current !== null) {
      window.clearInterval(clockTimer.current);
      clockTimer.current = null;
    }
  }

  function startClock() {
    stopClock();
    clockStarted.current = Date.now();
    setScanClock(0);
    clockTimer.current = window.setInterval(() => {
      setScanClock(Date.now() - clockStarted.current);
    }, 100);
  }

  async function runScan() {
    if (!accessToken) {
      return;
    }
    if (files.length < 1 || files.length > 2) {
      setError("Загрузите одну или две стороны документа");
      return;
    }
    const body = new FormData();
    body.append("profileId", profileId);
    for (const file of files) {
      body.append("documents", file);
    }
    const controller = new AbortController();
    scanAbort.current = controller;
    setPending("read");
    startClock();
    setError(null);
    setScanLines([]);
    try {
      const loaded = await recognizeVerification(
        accessToken,
        body,
        controller.signal,
        (text) => {
          setScanLines((current) => [...current, text]);
        },
        "/api/profile/verification/structured",
      );
      setView(loaded);
      setFields(Object.fromEntries(loaded.facts.map((fact) => [fact.field, fact.value])));
      setConfirmed(false);
      onUpdated();
    } catch (reason: unknown) {
      if (controller.signal.aborted) {
        setScanLines((current) => [...current, "Сканирование остановлено. Результат: процесс прерван."]);
        setError("Сканирование остановлено");
      } else {
        setError(reason instanceof Error ? reason.message : "Не удалось прочитать документ");
      }
    } finally {
      if (scanAbort.current === controller) {
        scanAbort.current = null;
      }
      stopClock();
      setPending(null);
    }
  }

  function onScan() {
    void runScan();
  }

  function stopScan() {
    scanAbort.current?.abort();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !view) {
      return;
    }
    if (!confirmed) {
      setError("Подтвердите, что данные отображаются корректно");
      return;
    }
    const payload: Record<string, string> = {};
    const extracted: Record<string, string> = {};
    for (const fact of view.facts) {
      extracted[fact.field] = fact.value;
      payload[fact.field] = fields[fact.field] ?? fact.value;
    }
    if (files.length < 1) {
      setError("Загрузите документ ещё раз и повторите сканирование");
      return;
    }
    const body = new FormData();
    body.append("profileId", view.profileId);
    body.append("documentClass", view.documentClass ?? "");
    body.append("confirmed", "true");
    body.append("fields", JSON.stringify(payload));
    body.append("extracted", JSON.stringify(extracted));
    for (const file of files) {
      body.append("documents", file);
    }
    setPending("submit");
    setError(null);
    try {
      const loaded = await submitVerificationForm(accessToken, body);
      setView(loaded);
      setFields(Object.fromEntries(loaded.facts.map((fact) => [fact.field, fact.value])));
      onUpdated();
      window.dispatchEvent(new Event("verification-updated"));
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить документ на проверку");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="mt-10 rounded-card border border-line bg-surface p-5">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Верификация</h2>
        {view ? <StatusBadge status={view.status} /> : null}
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
        {individual
          ? "Загрузите фото документа. Класс определится сам. Таблица появится после проверки, а в кабинет попадёт только после «Зафиксировать»."
          : "Загрузите выписку KRS, CEIDG или другой документ компании. Класс определится сам."}
      </p>
      {view?.status === "REJECTED" && view.comment ? (
        <p className="mt-3 text-sm text-red-700">{view.comment}</p>
      ) : null}
      {view?.status === "PENDING" ? (
        <p className="mt-3 text-sm text-ink">Документ на проверке. Сертификация открыта. Добавление авто откроется после статуса «Подтверждено».</p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}

      <div className="mt-5 space-y-3">
        <div>
          <p className="mb-2 text-sm">Фото документа, одна или две стороны</p>
          <UploadPill
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={pending !== null}
            onFiles={setFiles}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={pending !== null} aria-busy={pending === "read"} className="gap-2 tabular-nums" onClick={onScan}>
            {pending === "read" ? <ScanSpinner /> : null}
            {pending === "read" ? "Сканируем…" : "Скан 2"}
            <span>{clockText(scanClock)}</span>
          </Button>
          {pending === "read" ? (
            <Button type="button" variant="secondary" onClick={stopScan}>
              Остановить
            </Button>
          ) : null}
        </div>
      </div>
      {view?.classLabel ? <p className="mt-4 text-sm text-ink">Класс документа: {view.classLabel}</p> : null}
      {view?.sideMessage ? <p className="mt-2 text-sm text-ink">{view.sideMessage}</p> : null}

      {editable.length > 0 ? (
        <form onSubmit={onSubmit} className="mt-6 grid gap-4 sm:grid-cols-2">
          {editable.map((fact) => (
            <label key={fact.field} className="block text-sm">
              {fact.label}
              <input
                value={fields[fact.field] ?? ""}
                onChange={(event) => setFields((current) => ({ ...current, [fact.field]: event.target.value }))}
                className={inputClass}
              />
            </label>
          ))}
          <div className="sm:col-span-2 space-y-3">
            <p className="text-sm leading-6 text-muted">
              Если графа отличается от документа и вы её исправите, в профиль запишется ваша версия. Ответственность за правку на вас.
            </p>
            <label className="flex items-start gap-3 text-sm leading-6">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              Всё отображается корректно
            </label>
            <Button type="submit" disabled={pending !== null || !confirmed || view?.status === "VERIFIED" || view?.status === "PENDING"}>
              {pending === "submit" ? "Фиксируем…" : "Зафиксировать"}
            </Button>
          </div>
        </form>
      ) : null}

      {structured && view ? (
        <form onSubmit={onSubmit} className="mt-6">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">Графа</th>
                  <th className="py-2 pr-3 font-medium">Оригинал</th>
                  <th className="py-2 pr-3 font-medium">Распознано</th>
                  <th className="py-2 pr-3 font-medium">Источник</th>
                  <th className="py-2 font-medium">Статус</th>
                </tr>
              </thead>
              <tbody>
                {templateRows.map((row) => {
                  const fact = view.facts.find((item) => item.field === row.field);
                  const mark = markStatus(fact?.status);
                  return (
                    <tr key={row.field} className="border-t border-line align-top">
                      <td className="py-2 pr-3">
                        <div className="font-medium">{row.graph}</div>
                        <div className="text-xs text-muted">{row.meaning}</div>
                      </td>
                      <td className="py-2 pr-3 text-muted">{row.original}</td>
                      <td className="py-2 pr-3">
                        <input
                          value={fields[row.field] ?? ""}
                          onChange={(event) => setFields((current) => ({ ...current, [row.field]: event.target.value }))}
                          className={inputClass}
                        />
                      </td>
                      <td className="py-2 pr-3">{templateSource}</td>
                      <td className="py-2">{mark ? <VerificationMark status={mark} /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {view.status === "PENDING" || view.status === "VERIFIED" ? null : (
            <div className="mt-4 space-y-3">
              <p className="text-sm leading-6 text-muted">
                Если графа отличается от документа и вы её исправите, в профиль запишется ваша версия. Ответственность за правку на вас.
              </p>
              <label className="flex items-start gap-3 text-sm leading-6">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                Всё отображается корректно
              </label>
              <Button type="submit" disabled={pending !== null || !confirmed}>
                {pending === "submit" ? "Фиксируем…" : "Зафиксировать"}
              </Button>
            </div>
          )}
        </form>
      ) : null}

      {view && view.facts.length > 0 && !structured ? (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Поле</th>
                <th className="py-2 pr-3 font-medium">Значение</th>
                <th className="py-2 pr-3 font-medium">Источник</th>
                <th className="py-2 font-medium">Статус</th>
              </tr>
            </thead>
            <tbody>
              {view.facts.map((fact) => {
                const mark = markStatus(fact.status);
                return (
                  <tr key={fact.field} className="border-t border-line">
                    <td className="py-2 pr-3">{fact.label}</td>
                    <td className="py-2 pr-3">{fact.value || "—"}</td>
                    <td className="py-2 pr-3">{SOURCE_LABEL[fact.source]}</td>
                    <td className="py-2">{mark ? <VerificationMark status={mark} /> : FACT_STATUS[fact.status]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      </div>
      <aside className="h-fit rounded-[10px] border border-line bg-page p-4 lg:sticky lg:top-6" aria-live="polite">
        <h3 className="text-sm font-semibold">Ход сканирования</h3>
        {scanLines.length === 0 ? (
          <p className="mt-3 text-sm leading-5 text-muted">Шаги появятся здесь. Каждый этап и его результат — на отдельной строке.</p>
        ) : (
          <ol className="mt-3 space-y-2">
            {scanLines.map((line, index) => (
              <li key={`${index}-${line}`} className="text-sm leading-5 text-ink">
                {line}
              </li>
            ))}
          </ol>
        )}
      </aside>
      </div>
    </section>
  );
}
