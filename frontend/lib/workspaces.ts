/** Switcher row. Same fields as getWorkspaceViews on the backend. */

export type ProfileType = "INDIVIDUAL" | "LEGAL_ENTITY";

export type MemberRole = "OWNER" | "DISPATCHER" | "ACCOUNTANT" | "MECHANIC";

export type RoleCode =
  | "DRIVER"
  | "LESSOR"
  | "TAXI_PARTNER"
  | "CAR_SERVICE"
  | "CAR_WASH"
  | "INSURER";

export type RoleStatus = "ACTIVE" | "SUSPENDED" | "MODERATION";

export type WorkspaceRole = {
  code: RoleCode;
  status: RoleStatus;
};

export type Workspace = {
  id: string;
  profile: {
    id: string;
    type: ProfileType;
    name: string;
  };
  memberRole: MemberRole;
  roles: readonly WorkspaceRole[];
  activeRoles: readonly RoleCode[];
  availableRoles: readonly RoleCode[];
  permissions: readonly string[];
};

const API_BASE = process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000";

const PROFILE_TYPES: readonly ProfileType[] = ["INDIVIDUAL", "LEGAL_ENTITY"];
const MEMBER_ROLES: readonly MemberRole[] = ["OWNER", "DISPATCHER", "ACCOUNTANT", "MECHANIC"];
const ROLE_CODES: readonly RoleCode[] = [
  "DRIVER",
  "LESSOR",
  "TAXI_PARTNER",
  "CAR_SERVICE",
  "CAR_WASH",
  "INSURER",
];
const ROLE_STATUSES: readonly RoleStatus[] = ["ACTIVE", "SUSPENDED", "MODERATION"];

function includes<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

function isWorkspace(value: unknown): value is Workspace {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  const profile = item.profile;
  if (typeof profile !== "object" || profile === null) {
    return false;
  }
  const row = profile as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof row.id === "string" &&
    includes(PROFILE_TYPES, row.type) &&
    typeof row.name === "string" &&
    includes(MEMBER_ROLES, item.memberRole) &&
    Array.isArray(item.roles) &&
    Array.isArray(item.activeRoles) &&
    Array.isArray(item.availableRoles) &&
    Array.isArray(item.permissions) &&
    item.permissions.every((permission) => typeof permission === "string") &&
    item.roles.every((role) => {
      if (typeof role !== "object" || role === null) {
        return false;
      }
      const entry = role as Record<string, unknown>;
      return includes(ROLE_CODES, entry.code) && includes(ROLE_STATUSES, entry.status);
    })
  );
}

export type WorkspaceSession = {
  userId: string;
  workspaces: Workspace[];
};

export class AuthRequired extends Error {
  constructor() {
    super("Войдите, чтобы открыть личный офис");
  }
}

/** Loads workspaces for the signed-in user. The token is the Supabase session. */
export async function fetchWorkspaces(accessToken: string): Promise<WorkspaceSession> {
  const response = await fetch(`${API_BASE}/api/workspaces`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body: unknown = await response.json().catch(() => null);
  if (response.status === 401) {
    throw new AuthRequired();
  }
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : "Не удалось загрузить профили";
    throw new Error(message);
  }
  if (typeof body !== "object" || body === null || !("workspaces" in body) || !Array.isArray(body.workspaces)) {
    throw new Error("Некорректный ответ сервера");
  }
  if (!body.workspaces.every(isWorkspace)) {
    throw new Error("Некорректный ответ сервера");
  }
  const sessionUserId =
    "userId" in body && typeof body.userId === "string" ? body.userId : "";
  if (sessionUserId.length === 0) {
    throw new Error("Некорректный ответ сервера");
  }
  return { userId: sessionUserId, workspaces: body.workspaces };
}
