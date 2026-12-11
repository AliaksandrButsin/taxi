"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./UploadPill.module.css";

const MIN_MS = 2000;

type UploadedTile = {
  key: string;
  name: string;
  file: File;
  done: boolean;
};

type UploadPillProps = {
  accept?: string;
  multiple?: boolean;
  maxFiles?: number;
  idleText?: string;
  busyText?: string;
  doneText?: string;
  disabled?: boolean;
  onFiles?: (files: File[]) => void;
  onUpload?: (file: File, onProgress: (percent: number) => void) => Promise<void>;
};

function networkEstimate(file: File): number {
  return Math.max(500, (file.size / (1024 * 1024)) * 20);
}

function FileIcon({ done }: { done: boolean }) {
  return (
    <span
      className={`relative flex h-16 w-16 items-center justify-center rounded-[10px] ${done ? "bg-[#FFCC00]" : "bg-[#EEF0F4]"}`}
    >
      <svg viewBox="0 0 32 32" className="h-9 w-9" aria-hidden="true">
        <path
          d="M7 4.5h12.2L26 11.2V26a2.5 2.5 0 0 1-2.5 2.5h-16A2.5 2.5 0 0 1 5 26V7a2.5 2.5 0 0 1 2-2.5z"
          fill={done ? "#18181B" : "#71717A"}
        />
        <path d="M19.2 4.5V11h6.5" fill={done ? "#FFCC00" : "#FFFFFF"} />
        <path d="M10 17.5h12M10 21.5h8" stroke={done ? "#FFCC00" : "#FFFFFF"} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {done ? (
        <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#18181B] text-[11px] font-bold leading-none text-[#FFCC00]">
          ✓
        </span>
      ) : null}
    </span>
  );
}

export default function UploadPill({
  accept,
  multiple = false,
  maxFiles,
  idleText = "Загрузить файл",
  busyText = "Загрузка...",
  doneText = "Файл загружен",
  disabled = false,
  onFiles,
  onUpload,
}: UploadPillProps) {
  const [phase, setPhase] = useState<"idle" | "uploading" | "done">("idle");
  const [label, setLabel] = useState(idleText);
  const [width, setWidth] = useState<number | null>(null);
  const [items, setItems] = useState<UploadedTile[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
    };
  }, []);

  function stopTimer() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function waitUntil(targetPercent: number, started: number, estimate: number, realPercent: () => number): Promise<void> {
    return new Promise((resolve) => {
      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - started;
        const timePercent = Math.min((elapsed / MIN_MS) * 100, 100);
        const simulated = Math.min((elapsed / estimate) * 100, 100);
        const real = onUpload ? realPercent() : simulated;
        const current = Math.max(10, Math.min(timePercent, real));
        setWidth(current);
        if (current + 0.1 >= targetPercent && (targetPercent < 100 || (timePercent >= 100 && real >= 100))) {
          stopTimer();
          resolve();
        }
      }, 30);
    });
  }

  function publish(next: UploadedTile[]) {
    onFiles?.(next.filter((item) => item.done).map((item) => item.file));
    if (next.length === 0) {
      setPhase("idle");
      setLabel(idleText);
    }
  }

  function remove(key: string) {
    setItems((current) => {
      const next = current.filter((item) => item.key !== key);
      publish(next);
      return next;
    });
  }

  async function run(picked: File[]) {
    const room = typeof maxFiles === "number" ? Math.max(0, maxFiles - items.length) : picked.length;
    const files = picked.slice(0, room);
    if (files.length === 0) {
      return;
    }
    stopTimer();
    setPhase("uploading");
    setLabel(busyText);
    setWidth(10);
    const started = Date.now();
    const estimate = Math.max(
      MIN_MS,
      files.reduce((sum, file) => sum + networkEstimate(file), 0),
    );
    let reported = 0;
    const realPercent = () => reported;
    const batch: UploadedTile[] = files.map((file, index) => ({
      key: `${file.name}-${file.size}-${file.lastModified}-${started}-${index}`,
      name: file.name,
      file,
      done: false,
    }));
    setItems((current) => [...current, ...batch]);

    try {
      for (let index = 0; index < batch.length; index += 1) {
        const item = batch[index];
        if (onUpload) {
          const share = 100 / batch.length;
          const base = index * share;
          await onUpload(item.file, (percent) => {
            reported = Math.min(100, base + (percent / 100) * share);
          });
          reported = (index + 1) * share;
        }
        await waitUntil(((index + 1) / batch.length) * 100, started, estimate, realPercent);
        setItems((current) => current.map((entry) => (entry.key === item.key ? { ...entry, done: true } : entry)));
        item.done = true;
      }
      setPhase("done");
      setWidth(null);
      setLabel(doneText);
      setItems((current) => {
        onFiles?.(current.filter((entry) => entry.done).map((entry) => entry.file));
        return current;
      });
    } catch {
      stopTimer();
      setItems((current) => current.filter((entry) => !batch.some((item) => item.key === entry.key && !entry.done)));
      setPhase("idle");
      setWidth(null);
      setLabel(idleText);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <label className={`${styles.button} ${phase === "uploading" ? styles.uploading : ""}`}>
        <div className={styles.progress} style={width === null ? undefined : { width: `${width}%`, transition: "none" }} />
        <span className={styles.label}>{label}</span>
        <input
          className={styles.input}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled || phase === "uploading"}
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (picked.length === 0) {
              return;
            }
            void run(picked);
          }}
        />
      </label>
      {items.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-2">
              <FileIcon done={item.done} />
              <span className="max-w-[9rem] truncate text-xs text-[#18181B]">{item.name}</span>
              <button
                type="button"
                className="text-lg leading-none text-[#18181B]"
                aria-label={`Удалить ${item.name}`}
                disabled={phase === "uploading"}
                onClick={() => remove(item.key)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
