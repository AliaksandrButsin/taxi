"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { getVerification } from "@/lib/profile-api";
import { useWorkspace } from "@/components/WorkspaceContext";

const LINKS = [
  { href: "/profile", label: "Кабинет" },
  { href: "/profile/cars", label: "Автомобили" },
  { href: "/profile/inspections", label: "Сертификация" },
] as const;

export function officeTitle(individual: boolean): string {
  return individual ? "Частное лицо" : "Компания";
}

export default function OfficeNav() {
  const pathname = usePathname();
  const { accessToken, workspace } = useWorkspace();
  const [certificationOpen, setCertificationOpen] = useState(false);

  useEffect(() => {
    if (!accessToken || !workspace) {
      setCertificationOpen(false);
      return;
    }
    let ignore = false;
    const load = () => {
      getVerification(accessToken, workspace.id)
        .then((loaded) => {
          if (!ignore) {
            setCertificationOpen(loaded.status === "PENDING" || loaded.status === "VERIFIED");
          }
        })
        .catch(() => {
          if (!ignore) {
            setCertificationOpen(false);
          }
        });
    };
    load();
    window.addEventListener("verification-updated", load);
    return () => {
      ignore = true;
      window.removeEventListener("verification-updated", load);
    };
  }, [accessToken, workspace]);

  return (
    <nav className="flex flex-wrap justify-end gap-2" aria-label="Личный офис">
      {LINKS.map((link) => {
        const active = pathname === link.href;
        if (link.href === "/profile/inspections" && !certificationOpen) {
          return (
            <span
              key={link.href}
              title="Сертификация откроется после фиксации документа со статусом «На проверке»"
              className="inline-flex h-11 cursor-not-allowed items-center rounded-[10px] bg-subtle px-4 text-sm font-semibold text-muted opacity-60"
            >
              {link.label}
            </span>
          );
        }
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`inline-flex h-11 items-center rounded-[10px] px-4 text-sm font-semibold ${
              active ? "bg-accent text-ink" : "bg-subtle text-ink"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function OfficeHeader({
  title,
  email,
  children,
}: {
  title: string;
  email?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium uppercase tracking-wide text-muted">Личный офис</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
        {children}
        {email !== undefined ? (
          <p className="mt-2 text-sm text-muted">{email ?? "Почта не указана"}</p>
        ) : null}
      </div>
      <OfficeNav />
    </div>
  );
}
