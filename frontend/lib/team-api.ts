export type TeamRole = "OWNER" | "DISPATCHER" | "ACCOUNTANT" | "MECHANIC";

export type InviteRole = Exclude<TeamRole, "OWNER">;

export type TeamPermission =
  | "profile.read"
  | "profile.update"
  | "members.invite"
  | "members.manage"
  | "documents.upload"
  | "documents.review"
  | "cars.view"
  | "cars.manage"
  | "finance.read";

export type TeamMember = {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  memberRole: TeamRole;
  permissions: readonly string[];
};

export const TEAM_PERMISSIONS: readonly TeamPermission[] = [
  "profile.read",
  "profile.update",
  "members.invite",
  "members.manage",
  "documents.upload",
  "documents.review",
  "cars.view",
  "cars.manage",
  "finance.read",
];

/** Default rights applied when a role is chosen. They stay editable before save. */
export const ROLE_DEFAULTS: Record<InviteRole, readonly TeamPermission[]> = {
  DISPATCHER: ["profile.read", "cars.view", "cars.manage", "documents.upload"],
  ACCOUNTANT: ["profile.read", "finance.read", "documents.upload"],
  MECHANIC: ["profile.read", "cars.view", "cars.manage"],
};

const API_BASE = process.env.NEXT_PUBLIC_CARS_API_BASE ?? "http://127.0.0.1:4000";

const ROLES: readonly TeamRole[] = ["OWNER", "DISPATCHER", "ACCOUNTANT", "MECHANIC"];

function membersUrl(profileId: string, memberId?: string): string {
  return memberId
    ? `${API_BASE}/api/profiles/${encodeURIComponent(profileId)}/members/${encodeURIComponent(memberId)}`
    : `${API_BASE}/api/profiles/${encodeURIComponent(profileId)}/members`;
}

function isMember(value: unknown): value is TeamMember {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.userId === "string" &&
    typeof item.fullName === "string" &&
    typeof item.email === "string" &&
    typeof item.memberRole === "string" &&
    (ROLES as readonly string[]).includes(item.memberRole) &&
    Array.isArray(item.permissions) &&
    item.permissions.every((permission) => typeof permission === "string")
  );
}

async function errorMessage(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  if (response.status === 401) {
    return "Войдите, чтобы открыть личный офис";
  }
  return "Не удалось выполнить запрос";
}

function authHeaders(accessToken: string, json = false): HeadersInit {
  return json
    ? { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }
    : { Authorization: `Bearer ${accessToken}` };
}

export async function fetchTeam(profileId: string, accessToken: string): Promise<TeamMember[]> {
  const response = await fetch(membersUrl(profileId), {
    cache: "no-store",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("members" in body) || !Array.isArray(body.members)) {
    throw new Error("Некорректный ответ сервера");
  }
  if (!body.members.every(isMember)) {
    throw new Error("Некорректный ответ сервера");
  }
  return body.members;
}

export async function inviteTeamMember(
  profileId: string,
  accessToken: string,
  email: string,
  memberRole: InviteRole,
): Promise<void> {
  const response = await fetch(membersUrl(profileId), {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ email, memberRole }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
}

export async function updateTeamMember(
  profileId: string,
  accessToken: string,
  memberId: string,
  memberRole: InviteRole,
  permissions: readonly string[],
): Promise<void> {
  const response = await fetch(membersUrl(profileId, memberId), {
    method: "PATCH",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ memberRole, permissions }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
}

export async function removeTeamMember(
  profileId: string,
  accessToken: string,
  memberId: string,
): Promise<void> {
  const response = await fetch(membersUrl(profileId, memberId), {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
}
