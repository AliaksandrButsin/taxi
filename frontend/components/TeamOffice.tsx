"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, buttonClass } from "@/components/ui/Button";
import {
  ROLE_DEFAULTS,
  TEAM_PERMISSIONS,
  fetchTeam,
  inviteTeamMember,
  removeTeamMember,
  updateTeamMember,
  type InviteRole,
  type TeamMember,
  type TeamRole,
} from "@/lib/team-api";
import type { Workspace } from "@/lib/workspaces";

const ROLE_LABEL: Record<TeamRole, string> = {
  OWNER: "Владелец",
  DISPATCHER: "Диспетчер",
  ACCOUNTANT: "Бухгалтер",
  MECHANIC: "Механик",
};

const PERMISSION_LABEL: Record<string, string> = {
  "profile.read": "профиль",
  "profile.update": "правка профиля",
  "members.invite": "приглашения",
  "members.manage": "состав команды",
  "documents.upload": "документы",
  "documents.review": "проверка документов",
  "cars.view": "просмотр машин",
  "cars.manage": "машины",
  "finance.read": "финансы",
};

const INVITE_ROLES: readonly InviteRole[] = ["DISPATCHER", "ACCOUNTANT", "MECHANIC"];

type Draft = { role: InviteRole; permissions: string[] };

function permissionLine(permissions: readonly string[]): string {
  if (permissions.length === 0) {
    return "Нет отдельных прав";
  }
  return permissions.map((item) => PERMISSION_LABEL[item] ?? item).join(", ");
}

function canManageTeam(workspace: Workspace): boolean {
  if (workspace.profile.type !== "LEGAL_ENTITY") {
    return false;
  }
  if (workspace.memberRole === "OWNER") {
    return true;
  }
  return (
    workspace.permissions.includes("members.manage") || workspace.permissions.includes("members.invite")
  );
}

function samePermissions(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const known = new Set(left);
  return right.every((item) => known.has(item));
}

export default function TeamOffice() {
  const router = useRouter();
  const { accessToken, workspace, status: workspaceStatus, error: workspaceError } = useWorkspace();
  const [members, setMembers] = useState<readonly TeamMember[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("DISPATCHER");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TeamMember | null>(null);

  const profileId = workspace?.profile.id ?? null;
  const manage = workspace ? canManageTeam(workspace) : false;

  useEffect(() => {
    if (workspaceStatus === "anonymous") {
      router.replace("/login?next=/profile");
    }
  }, [router, workspaceStatus]);

  useEffect(() => {
    if (!profileId || !accessToken || !manage) {
      setMembers([]);
      setDrafts({});
      setStatus("idle");
      setError(null);
      return;
    }
    let ignore = false;
    setStatus("loading");
    setNotice(null);
    fetchTeam(profileId, accessToken)
      .then((items) => {
        if (ignore) {
          return;
        }
        setMembers(items);
        setDrafts(draftsFrom(items));
        setError(null);
        setStatus("ready");
      })
      .catch((reason: unknown) => {
        if (ignore) {
          return;
        }
        setStatus("error");
        setError(reason instanceof Error ? reason.message : "Не удалось загрузить команду");
      });
    return () => {
      ignore = true;
    };
  }, [accessToken, manage, profileId]);

  async function reload() {
    if (!profileId || !accessToken) {
      return;
    }
    const items = await fetchTeam(profileId, accessToken);
    setMembers(items);
    setDrafts(draftsFrom(items));
  }

  async function onInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileId || !accessToken) {
      return;
    }
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      await inviteTeamMember(profileId, accessToken, email, role);
      await reload();
      setEmail("");
      setNotice("Сотрудник добавлен в команду");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Не удалось пригласить сотрудника");
    } finally {
      setSaving(false);
    }
  }

  function onRole(memberId: string, next: InviteRole) {
    setDrafts((current) => ({
      ...current,
      [memberId]: { role: next, permissions: [...ROLE_DEFAULTS[next]] },
    }));
  }

  function onPermission(memberId: string, permission: string, checked: boolean) {
    setDrafts((current) => {
      const draft = current[memberId];
      if (!draft) {
        return current;
      }
      const permissions = checked
        ? [...draft.permissions, permission]
        : draft.permissions.filter((item) => item !== permission);
      return { ...current, [memberId]: { ...draft, permissions } };
    });
  }

  async function onSave(member: TeamMember) {
    const draft = drafts[member.id];
    if (!profileId || !accessToken || !draft) {
      return;
    }
    setBusyId(member.id);
    setError(null);
    setNotice(null);
    try {
      await updateTeamMember(profileId, accessToken, member.id, draft.role, draft.permissions);
      await reload();
      setNotice("Права сохранены");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить права");
    } finally {
      setBusyId(null);
    }
  }

  async function onRemove(member: TeamMember) {
    if (!profileId || !accessToken) {
      return;
    }
    setBusyId(member.id);
    setError(null);
    setNotice(null);
    try {
      await removeTeamMember(profileId, accessToken, member.id);
      setPendingDelete(null);
      await reload();
      setNotice("Сотрудник удалён из команды");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Не удалось удалить сотрудника");
    } finally {
      setBusyId(null);
    }
  }

  const employees = members.filter((member) => member.memberRole !== "OWNER");

  return (
    <section className="mt-10">
      <h2 className="text-2xl font-semibold">Команда</h2>

      {workspaceStatus === "loading" ? <p className="mt-6 text-sm text-muted">Загрузка профиля…</p> : null}
      {workspaceStatus === "error" ? (
        <p className="mt-6 text-sm text-ink">{workspaceError ?? "Не удалось загрузить профиль"}</p>
      ) : null}

      {workspace && workspace.profile.type === "INDIVIDUAL" ? (
        <p className="mt-6 max-w-2xl rounded-card border border-line bg-surface p-5 text-sm leading-6 text-ink">
          Команда есть только у компании. Сейчас выбран профиль физлица «{workspace.profile.name}».
          Переключите профиль в шапке.
        </p>
      ) : null}

      {workspace && workspace.profile.type === "LEGAL_ENTITY" && !manage ? (
        <p className="mt-6 max-w-2xl rounded-card border border-line bg-surface p-5 text-sm leading-6 text-ink">
          Нет прав управлять командой компании «{workspace.profile.name}».
        </p>
      ) : null}

      {manage ? (
        <>
          <p className="mt-6 max-w-2xl text-sm leading-6 text-muted">
            Сотрудники профиля «{workspace?.profile.name}». Смена роли подставляет права по умолчанию, их можно
            поправить и сохранить.
          </p>
          <form
            onSubmit={onInvite}
            className="mt-8 grid gap-3 rounded-card border border-line bg-surface p-5 md:grid-cols-[1fr_220px_auto] md:items-end"
          >
            <label className="block text-sm font-medium text-ink">
              Email
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                className="mt-2 h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-[15px] text-ink outline-none"
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              Роль
              <select
                value={role}
                onChange={(event) => setRole(event.target.value as InviteRole)}
                className="mt-2 h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-[15px] text-ink"
              >
                {INVITE_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {ROLE_LABEL[item]}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={saving || status === "loading" || busyId !== null}>
              {saving ? "Приглашаем…" : "Пригласить"}
            </Button>
          </form>

          {notice ? <p className="mt-4 text-sm text-success-text">{notice}</p> : null}
          {error ? <p className="mt-4 text-sm text-ink">{error}</p> : null}
          {status === "loading" ? <p className="mt-8 text-sm text-muted">Загрузка команды…</p> : null}

          {status === "ready" ? (
            <ul className="mt-8 space-y-3">
              {members.map((member) => {
                const draft = drafts[member.id];
                const busy = busyId === member.id;
                const dirty =
                  member.memberRole !== "OWNER" &&
                  draft !== undefined &&
                  (draft.role !== member.memberRole || !samePermissions(draft.permissions, member.permissions));
                return (
                  <li key={member.id} className="rounded-card border border-line bg-surface p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-semibold">{member.fullName}</h2>
                        <p className="mt-1 text-sm text-muted">{member.email}</p>
                      </div>
                      {member.memberRole === "OWNER" || !draft ? (
                        <span className="rounded-badge bg-accent px-2 py-1 text-sm font-medium text-ink">
                          {ROLE_LABEL.OWNER}
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Роль ${member.fullName}`}
                            value={draft.role}
                            disabled={busy || saving}
                            onChange={(event) => onRole(member.id, event.target.value as InviteRole)}
                            className="h-11 rounded-[10px] border border-line bg-surface px-3 text-[15px] text-ink"
                          >
                            {INVITE_ROLES.map((item) => (
                              <option key={item} value={item}>
                                {ROLE_LABEL[item]}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className={buttonClass("secondary")}
                            disabled={busy || saving}
                            onClick={() => setPendingDelete(member)}
                          >
                            Удалить
                          </button>
                        </div>
                      )}
                    </div>
                    {member.memberRole === "OWNER" || !draft ? (
                      <p className="mt-3 text-sm text-ink">Права: {permissionLine(member.permissions)}</p>
                    ) : (
                      <fieldset className="mt-4" disabled={busy || saving}>
                        <legend className="text-sm font-medium text-ink">Права</legend>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {TEAM_PERMISSIONS.map((permission) => (
                            <label key={permission} className="flex items-center gap-2 text-sm text-ink">
                              <input
                                type="checkbox"
                                checked={draft.permissions.includes(permission)}
                                onChange={(event) => onPermission(member.id, permission, event.target.checked)}
                              />
                              {PERMISSION_LABEL[permission]}
                            </label>
                          ))}
                        </div>
                        <Button
                          type="button"
                          className="mt-4"
                          disabled={!dirty || busy || saving}
                          onClick={() => void onSave(member)}
                        >
                          {busy ? "Сохраняем…" : "Сохранить"}
                        </Button>
                      </fieldset>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {status === "ready" && employees.length === 0 ? (
            <p className="mt-4 rounded-card border border-dashed border-line bg-surface p-5 text-sm leading-6 text-muted">
              В команде пока только владелец. Пригласите первого сотрудника: диспетчера, бухгалтера или механика.
            </p>
          ) : null}
        </>
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-card border border-line bg-surface p-5" role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold">Удалить сотрудника</h2>
            <p className="mt-3 text-sm leading-6 text-ink">
              Вы уверены, что хотите удалить {pendingDelete.fullName} из команды?
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busyId !== null}
                onClick={() => void onRemove(pendingDelete)}
              >
                {busyId === pendingDelete.id ? "Удаляем…" : "Удалить"}
              </Button>
              <button
                type="button"
                className={buttonClass("secondary")}
                disabled={busyId !== null}
                onClick={() => setPendingDelete(null)}
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function draftsFrom(items: readonly TeamMember[]): Record<string, Draft> {
  const drafts: Record<string, Draft> = {};
  for (const member of items) {
    if (member.memberRole === "OWNER") {
      continue;
    }
    drafts[member.id] = {
      role: member.memberRole,
      permissions: [...member.permissions],
    };
  }
  return drafts;
}
