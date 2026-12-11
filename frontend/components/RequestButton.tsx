"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";

export default function RequestButton() {
  const [sent, setSent] = useState(false);

  return (
    <div className="mt-5">
      <Button type="button" onClick={() => setSent(true)}>
        Оставить заявку
      </Button>
      {sent ? (
        <p className="mt-3 text-sm text-muted">
          Заявка пока не отправляется. Контакты владельца откроются только после
          заявки, когда подключится бэкенд.
        </p>
      ) : null}
    </div>
  );
}
