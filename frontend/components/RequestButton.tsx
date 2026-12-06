"use client";

import { useState } from "react";

export default function RequestButton() {
  const [sent, setSent] = useState(false);

  return (
    <div className="mt-5">
      <button
        type="button"
        onClick={() => setSent(true)}
        className="rounded-full bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800"
      >
        Оставить заявку
      </button>
      {sent ? (
        <p className="mt-3 text-sm text-stone-600">
          Заявка пока не отправляется. Контакты владельца откроются только после
          заявки, когда подключится бэкенд.
        </p>
      ) : null}
    </div>
  );
}
