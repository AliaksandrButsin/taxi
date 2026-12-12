"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { signOut, watchSession } from "@/lib/supabase";

export default function AuthNav() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let ignore = false;
    let unsubscribe = () => {};
    unsubscribe = watchSession((session) => {
      if (ignore) {
        return;
      }
      setSignedIn(Boolean(session));
      setReady(true);
    });
    return () => {
      ignore = true;
      unsubscribe();
    };
  }, []);

  if (!ready) {
    return <span className="text-muted">…</span>;
  }

  if (!signedIn) {
    return (
      <Link href="/login" className="hover:underline">
        Войти
      </Link>
    );
  }

  return (
    <>
      <Link href="/profile" className="hover:underline">
        Личный офис
      </Link>
      <button
        type="button"
        className="hover:underline"
        onClick={() => {
          void signOut().finally(() => {
            window.location.assign("/");
          });
        }}
      >
        Выйти
      </button>
    </>
  );
}
