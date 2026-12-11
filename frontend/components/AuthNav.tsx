"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

export default function AuthNav() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let ignore = false;
    let unsubscribe = () => {};
    void getSupabase().then((client) => {
      if (ignore) {
        return;
      }
      if (!client) {
        setSignedIn(false);
        setReady(true);
        return;
      }
      void client.auth.getSession().then(({ data }) => {
        if (!ignore) {
          setSignedIn(Boolean(data.session));
          setReady(true);
        }
      });
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        if (ignore) {
          return;
        }
        setSignedIn(Boolean(session));
        setReady(true);
      });
      unsubscribe = () => data.subscription.unsubscribe();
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
          void getSupabase()
            .then((client) => client?.auth.signOut())
            .finally(() => {
              window.location.assign("/");
            });
        }}
      >
        Выйти
      </button>
    </>
  );
}
