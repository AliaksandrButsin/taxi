"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { OfficeHeader } from "@/components/OfficeNav";
import { getVerification } from "@/lib/profile-api";
import { useWorkspace } from "@/components/WorkspaceContext";

export default function OfficeInspectionsPage() {
  const router = useRouter();
  const { workspace, status, accessToken } = useWorkspace();
  const [open, setOpen] = useState<boolean | null>(null);

  useEffect(() => {
    if (status === "anonymous") {
      router.replace("/login?next=/profile/inspections");
    }
  }, [router, status]);

  useEffect(() => {
    if (!accessToken || !workspace) {
      setOpen(null);
      return;
    }
    let ignore = false;
    getVerification(accessToken, workspace.id)
      .then((loaded) => {
        if (!ignore) {
          setOpen(loaded.status === "PENDING" || loaded.status === "VERIFIED");
        }
      })
      .catch(() => {
        if (!ignore) {
          setOpen(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [accessToken, workspace]);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <OfficeHeader title="Сертификация" />
      {open === false ? (
        <p className="mt-6 max-w-2xl text-sm leading-6 text-muted">
          Сертификация откроется после того, как документ будет зафиксирован и получит статус «На проверке».
        </p>
      ) : (
        <p className="mt-6 max-w-2xl rounded-card border border-line bg-surface p-5 text-sm leading-6 text-ink">
          Сертификация профиля {workspace ? `«${workspace.profile.name}»` : ""} появится здесь: станция, класс,
          сертификат и QR. Раздел пока только обозначен.
        </p>
      )}
    </main>
  );
}
