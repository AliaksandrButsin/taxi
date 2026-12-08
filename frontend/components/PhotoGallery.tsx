"use client";

import { useEffect, useState } from "react";

export type GalleryShot = {
  src: string;
  alt: string;
};

export default function PhotoGallery({ photos }: { photos: GalleryShot[] }) {
  const [index, setIndex] = useState<number | null>(null);
  const open = index !== null ? photos[index] : null;

  useEffect(() => {
    if (index === null) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIndex(null);
      }
      if (event.key === "ArrowRight") {
        setIndex((current) => (current === null ? current : (current + 1) % photos.length));
      }
      if (event.key === "ArrowLeft") {
        setIndex((current) =>
          current === null ? current : (current - 1 + photos.length) % photos.length,
        );
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, photos.length]);

  if (photos.length === 0) {
    return <p className="mt-4 text-sm text-stone-600">Фото пока нет.</p>;
  }

  function step(delta: number) {
    setIndex((current) => {
      if (current === null) {
        return current;
      }
      return (current + delta + photos.length) % photos.length;
    });
  }

  return (
    <>
      <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        {photos.map((photo, photoIndex) => (
          <li key={`${photo.alt}-${photoIndex}`}>
            <button
              type="button"
              onClick={() => setIndex(photoIndex)}
              className="w-full overflow-hidden rounded-2xl border border-stone-200 bg-white text-left"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.src} alt={photo.alt} className="h-36 w-full object-cover" />
              <span className="block px-3 py-2 text-sm text-stone-700">{photo.alt}</span>
            </button>
          </li>
        ))}
      </ul>
      {open && index !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={open.alt}
          onClick={() => setIndex(null)}
        >
          <div className="relative max-h-[90vh] max-w-5xl" onClick={(event) => event.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={open.src} alt={open.alt} className="max-h-[80vh] max-w-full rounded-xl object-contain" />
            <p className="mt-3 text-center text-sm text-white">
              {open.alt} · {index + 1} / {photos.length}
            </p>
            <button
              type="button"
              onClick={() => setIndex(null)}
              className="absolute -top-3 right-0 rounded-full bg-white px-3 py-1 text-sm"
            >
              Закрыть
            </button>
            {photos.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white px-3 py-2 text-sm"
                >
                  Назад
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  className="absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 rounded-full bg-white px-3 py-2 text-sm"
                >
                  Дальше
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
