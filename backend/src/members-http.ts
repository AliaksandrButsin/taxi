import { randomUUID } from "crypto";
import type {
  MemberRole,
  Permission,
  Profile,
  ProfileMember,
  UserAccount,
  VerificationStatus,
} from "./modules/users";
import {
  adoptCompanySnapshot,
  assertCanReadProfile,
  inviteMemberByEmail,
  listMembers,
  removeMember,
  updateMemberAccess,
} from "./modules/users";
import type { MemberDirectoryEntry } from "./modules/users";
import { prisma } from "./cars-http";

const INVITE_ROLES = ["DISPATCHER", "ACCOUNTANT", "MECHANIC"] as const;
type InviteRole = (typeof INVITE_ROLES)[number];

const PERMISSIONS: readonly Permission[] = [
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

export class MembersError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function asPermissions(values: readonly string[]): Permission[] {
  return values.filter((item): item is Permission => (PERMISSIONS as readonly string[]).includes(item));
}

function asMemberRole(value: string): MemberRole | null {
  if (value === "OWNER" || value === "DISPATCHER" || value === "ACCOUNTANT" || value === "MECHANIC") {
    return value;
  }
  return null;
}

function asVerification(value: string): VerificationStatus {
  if (value === "UNVERIFIED" || value === "PENDING" || value === "VERIFIED" || value === "REJECTED") {
    return value;
  }
  return "UNVERIFIED";
}

function translateInviteError(error: unknown): MembersError {
  if (error instanceof MembersError) {
    return error;
  }
  const message = error instanceof Error ? error.message : "";
  if (message.includes("already a member") || message.includes("owner is already")) {
    return new MembersError("Уже в команде", 409);
  }
  if (message.includes("legal entity")) {
    return new MembersError("Команда есть только у компании", 400);
  }
  if (message.includes("Not allowed")) {
    return new MembersError("Нет прав", 403);
  }
  if (message.includes("email is invalid") || message.includes("email is required")) {
    return new MembersError("Некорректный email", 400);
  }
  if (message.includes("cannot be changed")) {
    return new MembersError("Роль владельца нельзя изменить", 400);
  }
  if (message.includes("cannot be removed")) {
    return new MembersError("Владельца нельзя удалить", 400);
  }
  if (message.includes("Member not found")) {
    return new MembersError("Сотрудник не найден", 404);
  }
  if (message.includes("Unknown permission")) {
    return new MembersError("Неизвестное право", 400);
  }
  if (message.includes("Not allowed to view")) {
    return new MembersError("Нет прав", 403);
  }
  if (message.includes("Profile not found")) {
    return new MembersError("Профиль не найден", 404);
  }
  return new MembersError("Не удалось пригласить сотрудника", 400);
}

async function syncProfile(profileId: string): Promise<void> {
  const profile = await prisma.profile.findUnique({
    where: { id: profileId },
    include: { members: { include: { user: true } } },
  });
  if (!profile) {
    throw new MembersError("Профиль не найден", 404);
  }
  const stored: Profile = {
    id: profile.id,
    type: profile.type === "LEGAL_ENTITY" ? "LEGAL_ENTITY" : "INDIVIDUAL",
    ownerUserId: profile.ownerUserId,
    name: profile.name,
    taxId: profile.taxId,
    iban: profile.iban,
    verificationStatus: asVerification(profile.verificationStatus),
    isAnonymous: profile.isAnonymous,
    hasPesel: profile.hasPesel,
    createdAt: profile.createdAt.toISOString(),
  };
  const people: { user: UserAccount; member: ProfileMember }[] = [];
  for (const row of profile.members) {
    const memberRole = asMemberRole(row.memberRole);
    if (!row.user.email || !memberRole) {
      continue;
    }
    people.push({
      user: {
        id: row.user.id,
        email: row.user.email,
        phone: row.user.phone,
        passwordHash: row.user.passwordHash ?? "demo",
        fullName: row.user.fullName ?? row.user.email,
        isPlatformAdmin: row.user.isPlatformAdmin,
        createdAt: row.user.createdAt.toISOString(),
      },
      member: {
        id: row.id,
        profileId: profile.id,
        userId: row.userId,
        memberRole,
        permissions: asPermissions(row.permissions),
        createdAt: row.createdAt.toISOString(),
      },
    });
  }
  adoptCompanySnapshot({ profile: stored, people });
}

function inviteRole(value: unknown): InviteRole {
  if (typeof value === "string" && (INVITE_ROLES as readonly string[]).includes(value)) {
    return value as InviteRole;
  }
  throw new MembersError("Выберите роль: диспетчер, бухгалтер или механик", 400);
}

function inviteEmail(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new MembersError("Укажите email сотрудника", 400);
  }
  return value.trim();
}

function permissionsOf(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new MembersError("Некорректный список прав", 400);
  }
  return value as string[];
}

/** Members of a profile for the signed-in user. */
export async function getProfileMembers(
  profileId: string,
  actorUserId: string,
): Promise<{
  profileId: string;
  actorUserId: string;
  members: readonly MemberDirectoryEntry[];
}> {
  await syncProfile(profileId);
  try {
    assertCanReadProfile(profileId, actorUserId);
  } catch (error) {
    throw translateInviteError(error);
  }
  return {
    profileId,
    actorUserId,
    members: listMembers(profileId),
  };
}

/** Invites an existing or new account. Rules come from inviteMember. */
export async function inviteProfileMember(
  profileId: string,
  body: unknown,
  actorUserId: string,
): Promise<MemberDirectoryEntry> {
  await syncProfile(profileId);
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const email = inviteEmail(record.email);
  const memberRole = inviteRole(record.memberRole);
  let invited: MemberDirectoryEntry;
  try {
    invited = inviteMemberByEmail({
      profileId,
      actorUserId,
      email,
      memberRole,
    });
  } catch (error) {
    throw translateInviteError(error);
  }

  const user = await prisma.user.upsert({
    where: { email: invited.email },
    update: {},
    create: {
      id: randomUUID(),
      kind: "individual",
      email: invited.email,
      fullName: invited.fullName,
      roles: [],
      passwordHash: "invited",
    },
  });
  const already = await prisma.profileMember.findUnique({
    where: { profileId_userId: { profileId, userId: user.id } },
  });
  if (!already) {
    await prisma.profileMember.create({
      data: {
        id: randomUUID(),
        profileId,
        userId: user.id,
        memberRole: invited.memberRole,
        permissions: [...invited.permissions],
      },
    });
  }
  return {
    ...invited,
    userId: user.id,
  };
}

/** Changes an employee role. Rules come from changeMemberRole. */
export async function updateProfileMember(
  profileId: string,
  memberId: string,
  body: unknown,
  actorUserId: string,
): Promise<MemberDirectoryEntry> {
  await syncProfile(profileId);
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const memberRole = inviteRole(record.memberRole);
  const permissions = permissionsOf(record.permissions);
  let updated: MemberDirectoryEntry;
  try {
    updated = updateMemberAccess({
      profileId,
      actorUserId,
      memberId,
      memberRole,
      ...(permissions === undefined ? {} : { permissions }),
    });
  } catch (error) {
    throw translateInviteError(error);
  }
  await prisma.profileMember.update({
    where: { id: memberId },
    data: { memberRole: updated.memberRole, permissions: [...updated.permissions] },
  });
  return updated;
}

/** Removes an employee. The owner cannot be removed. Rules come from removeMember. */
export async function deleteProfileMember(
  profileId: string,
  memberId: string,
  actorUserId: string,
): Promise<void> {
  await syncProfile(profileId);
  try {
    removeMember(profileId, actorUserId, memberId);
  } catch (error) {
    throw translateInviteError(error);
  }
  await prisma.profileMember.delete({ where: { id: memberId } });
}
