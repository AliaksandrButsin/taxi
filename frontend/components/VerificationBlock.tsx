"use client";

import { FormEvent, useState } from "react";

type Skip = { side: "front" | "back"; reason: string };

export default function VerificationBlock() {
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [documents, setDocuments] = useState<unknown[] | null>(null);
  const [skipped, setSkipped] = useState<Skip[]>([]);
  const [agreed, setAgreed] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setDocuments(null);
    setSkipped([]);
    if (!front && !back) {
      setMessage("Загрузите фото документа.");
      return;
    }
    if (!agreed) {
      setMessage("Подтвердите передачу фото на распознавание.");
      return;
    }

    setLoading(true);
    try {
      const body = new FormData();
      if (front) body.append("front", front);
      if (back) body.append("back", back);
      body.append("consent", "yes");
      const response = await fetch("/api/documents/scan", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        documents?: unknown[];
        skipped?: Skip[];
      } | null;
      if (response.status === 401) {
        setMessage("Нужно войти, чтобы сканировать документ.");
        return;
      }
      if (!response.ok) {
        setMessage(payload?.error ?? "Не удалось распознать документ.");
        return;
      }
      const nextDocuments = payload?.documents ?? [];
      const nextSkipped = payload?.skipped ?? [];
      setDocuments(nextDocuments);
      setSkipped(nextSkipped);
      if (nextDocuments.length === 0) {
        setMessage("Файл не сканируется.");
      }
    } catch {
      setMessage("Не удалось распознать документ.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl px-6 py-10">
      <article className="rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Верификация</h2>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          Загрузите фото одной или обеих сторон документа. Если обе стороны
          относятся к одному документу, получится один JSON. Фото передаётся
          внешней модели, которая читает поля документа.
        </p>
        <form onSubmit={onSubmit} className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="text-sm">
            <span className="font-medium">Лицевая сторона</span>
            <input
              className="mt-2 block w-full text-sm"
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              onChange={(event) => setFront(event.target.files?.item(0) ?? null)}
            />
          </label>
          <label className="text-sm">
            <span className="font-medium">Оборотная сторона</span>
            <input
              className="mt-2 block w-full text-sm"
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              onChange={(event) => setBack(event.target.files?.item(0) ?? null)}
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-stone-700 md:col-span-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
            />
            <span>Согласен на передачу фото внешней модели для распознавания.</span>
          </label>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={loading}
              className="rounded-full bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-60"
            >
              скан три
            </button>
            {loading ? (
              <p className="mt-3 text-sm text-stone-600">Читаем документ…</p>
            ) : null}
            {message ? <p className="mt-3 text-sm text-stone-600">{message}</p> : null}
            {skipped.map((item) => (
              <p key={item.side} className="mt-3 text-sm text-stone-600">
                {item.side === "front" ? "Лицевая сторона" : "Оборотная сторона"}: этот
                файл не сканируется.
              </p>
            ))}
            {documents && documents.length > 1
              ? documents.map((document, index) => (
                  <div key={index} className="mt-4">
                    <p className="text-sm font-medium">Документ {index + 1}</p>
                    <pre className="mt-2 overflow-x-auto rounded-xl bg-stone-50 p-4 text-xs leading-5 text-stone-800">
                      {JSON.stringify(document, null, 2)}
                    </pre>
                  </div>
                ))
              : documents?.map((document, index) => (
                  <pre
                    key={index}
                    className="mt-4 overflow-x-auto rounded-xl bg-stone-50 p-4 text-xs leading-5 text-stone-800"
                  >
                    {JSON.stringify(document, null, 2)}
                  </pre>
                ))}
          </div>
        </form>
      </article>
    </section>
  );
}
