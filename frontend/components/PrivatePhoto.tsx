"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

const PLACEHOLDER = "/catalog-placeholder.svg";

export function PrivatePhoto({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [shown, setShown] = useState(src.startsWith("/api/photos/") ? "" : src);

  useEffect(() => {
    if (!src.startsWith("/api/photos/")) {
      setShown(src);
      return;
    }
    let cancelled = false;
    let objectUrl = "";
    getSupabase()
      .then(async (client) => {
        const token = (await client?.auth.getSession())?.data.session?.access_token;
        if (!token) {
          return null;
        }
        const response = await fetch(src, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) {
          return null;
        }
        return response.blob();
      })
      .then((blob) => {
        if (cancelled || !blob) {
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setShown(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={shown || PLACEHOLDER} alt={alt} className={className} />
  );
}
