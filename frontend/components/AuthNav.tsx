"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase, supabaseConfigured } from "@/lib/supabase";

export default function AuthNav() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let ignore = false;
    if (!supabaseConfigured) {
      setSignedIn(false);
      setReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      if (!ignore) {
        setSignedIn(Boolean(data.session));
        setReady(true);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
      setReady(true);
    });
    return () => {
      ignore = true;
      data.subscription.unsubscribe();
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
          void supabase.auth.signOut().finally(() => {
            window.location.assign("/");
          });
        }}
      >
        Выйти
      </button>
    </>
  );
}
