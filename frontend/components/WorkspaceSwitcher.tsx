"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useWorkspace } from "@/components/WorkspaceContext";
import type { MemberRole, ProfileType, RoleCode, RoleStatus, Workspace } from "@/lib/workspaces";

const PROFILE_LABEL: Record<ProfileType, string> = {
  INDIVIDUAL: "Физлицо",
  LEGAL_ENTITY: "Компания",
};

const MEMBER_LABEL: Record<MemberRole, string> = {
  OWNER: "владелец",
  DISPATCHER: "диспетчер",
  ACCOUNTANT: "бухгалтер",
  MECHANIC: "механик",
};

const ROLE_LABEL: Record<RoleCode, string> = {
  DRIVER: "Водитель",
  LESSOR: "Арендодатель",
  TAXI_PARTNER: "Партнёр такси",
  CAR_SERVICE: "Автосервис",
  CAR_WASH: "Мойка",
  INSURER: "Страховщик",
};

const STATUS_LABEL: Record<RoleStatus, string> = {
  ACTIVE: "активна",
  MODERATION: "модерация",
  SUSPENDED: "приостановлена",
};

function roleLine(workspace: Workspace): string {
  if (workspace.roles.length === 0) {
    return "Роли не подключены";
  }
  return workspace.roles
    .map((role) => `${ROLE_LABEL[role.code]} · ${STATUS_LABEL[role.status]}`)
    .join(", ");
}

export default function WorkspaceSwitcher() {
  const { workspaces, workspace, status, error, setWorkspaceId } = useWorkspace();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (status === "anonymous") {
    return null;
  }

  if (status === "loading") {
    return (
      <div className="flex min-h-11 min-w-[240px] items-center rounded-[10px] border border-line bg-surface px-3 text-sm text-muted">
        Загрузка профилей…
      </div>
    );
  }

  if (status === "error" || !workspace) {
    return (
      <div className="flex min-h-11 min-w-[240px] items-center rounded-[10px] border border-line bg-surface px-3 text-sm text-ink">
        {error ?? "Нет профилей"}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="flex min-h-11 min-w-[240px] items-center justify-between gap-3 rounded-[10px] border border-line bg-surface px-3 py-1.5 text-left text-ink"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{workspace.profile.name}</span>
          <span className="block truncate text-xs text-muted">
            {PROFILE_LABEL[workspace.profile.type]} · {MEMBER_LABEL[workspace.memberRole]}
          </span>
          <span className="block truncate text-xs text-ink">{roleLine(workspace)}</span>
        </span>
        <span className="text-xs text-muted" aria-hidden>
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute left-0 z-20 mt-2 w-80 rounded-card border border-line bg-surface p-1 shadow-sm"
        >
          {workspaces.map((item) => {
            const selected = item.id === workspace.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`block w-full rounded-[10px] px-3 py-2 text-left ${
                  selected ? "bg-accent text-ink" : "hover:bg-subtle"
                }`}
                onClick={() => {
                  setWorkspaceId(item.id);
                  setOpen(false);
                }}
              >
                <span className="block text-sm font-semibold">{item.profile.name}</span>
                <span className={`mt-0.5 block text-xs ${selected ? "text-ink" : "text-muted"}`}>
                  {PROFILE_LABEL[item.profile.type]} · {MEMBER_LABEL[item.memberRole]}
                </span>
                <span className="mt-1 block text-xs text-ink">{roleLine(item)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function CurrentWorkspace() {
  const { workspace, status, error } = useWorkspace();
  if (status === "loading") {
    return <p className="mt-6 text-sm text-muted">Загружаем профили с сервера…</p>;
  }
  if (status === "error" || !workspace) {
    return <p className="mt-6 text-sm text-ink">{error ?? "Нет доступных профилей"}</p>;
  }
  return (
    <p className="mt-6 max-w-2xl text-sm text-muted">
      Текущий профиль: <span className="font-semibold text-ink">{workspace.profile.name}</span>
      {" · "}
      {PROFILE_LABEL[workspace.profile.type]} · {MEMBER_LABEL[workspace.memberRole]}
      . Роли: {roleLine(workspace)}.
    </p>
  );
}
