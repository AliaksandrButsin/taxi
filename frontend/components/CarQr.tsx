"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { reviewPageUrl } from "@/lib/reviews-api";

export default function CarQr({ registrationNumber }: { registrationNumber: string }) {
  const url = reviewPageUrl(registrationNumber);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: "M" })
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
  }, [url]);

  return (
    <figure className="mt-4 w-fit">
      <a href={url} className="inline-block">
        {src ? (
          // The image is a generated data URL, not a remote asset.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={`QR-код, открывает ${url}`}
            width={240}
            height={240}
            className="rounded-xl border border-line"
          />
        ) : (
          <p className="text-sm text-muted">Готовим QR-код…</p>
        )}
      </a>
      <figcaption className="mt-2 text-sm text-muted">
        <a href={url} className="font-medium font-medium text-ink underline decoration-accent decoration-2 underline-offset-4">
          {url}
        </a>
      </figcaption>
    </figure>
  );
}
