"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

export default function CarQr({ registrationNumber }: { registrationNumber: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const path = `/review/${encodeURIComponent(registrationNumber)}`;

  useEffect(() => {
    const url = `${window.location.origin}${path}`;
    let cancelled = false;
    QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: "M" })
      .then((dataUrl) => {
        if (!cancelled) {
          setSrc(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSrc(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  return (
    <figure className="mt-4 w-fit">
      {src ? (
        // The image is a generated data URL, not a remote asset.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={`QR-код автомобиля ${registrationNumber}`}
          width={220}
          height={220}
          className="rounded-xl border border-stone-200"
        />
      ) : (
        <p className="text-sm text-stone-500">Готовим QR-код…</p>
      )}
      <figcaption className="mt-2 text-sm text-stone-600">
        Регистрационный номер{" "}
        <a href={path} className="font-medium text-amber-800 hover:underline">
          {registrationNumber}
        </a>
      </figcaption>
    </figure>
  );
}
