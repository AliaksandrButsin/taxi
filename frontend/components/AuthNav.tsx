"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AuthNav() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let ignore = false;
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
    return <span className="text-stone-400">…</span>;
  }

  if (!signedIn) {
    return (
      <Link href="/login" className="hover:text-amber-800">
        Войти
      </Link>
    );
  }

  return (
    <>
      <Link href="/profile" className="hover:text-amber-800">
        Кабинет
      </Link>
      <Link href="/add-car" className="hover:text-amber-800">
        Добавить авто
      </Link>
      <button
        type="button"
        className="hover:text-amber-800"
        onClick={() => {
          void supabase.auth.signOut();
        }}
      >
        Выйти
      </button>
    </>
  );
}
