import { randomUUID } from "crypto";
import type { MemberRole, Permission, ProfileType, RoleCode, WorkspaceRole, WorkspaceView } from "./modules/users";
import { describeWorkspace } from "./modules/users";
import { prisma } from "./cars-http";

const ANNA_EMAIL = "anna@example.com";
const DISPATCHER_EMAIL = "dispatcher@example.com";
const ANNA_ID = "11111111-1111-4111-8111-111111111111";
const DISPATCHER_ID = "22222222-2222-4222-8222-222222222222";
const INDIVIDUAL_ID = "prf_anna";
const COMPANY_ID = "prf_nowak_taxi";

const OWNER_PERMISSIONS = [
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

const DISPATCHER_PERMISSIONS = ["profile.read", "cars.manage", "documents.upload"];

export class WorkspaceError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let demoReady: Promise<string> | null = null;

/** Anna, her company, and the dispatcher. Inserts only these rows. */
function ensureDemo(): Promise<string> {
  if (!demoReady) {
    demoReady = insertDemo().catch((error: unknown) => {
      demoReady = null;
      throw error;
    });
  }
  return demoReady;
}

async function insertDemo(): Promise<string> {
  const driver = await prisma.role.findUnique({ where: { code: "DRIVER" } });
  const partner = await prisma.role.findUnique({ where: { code: "TAXI_PARTNER" } });
  if (!driver || !partner) {
    throw new WorkspaceError("Справочник ролей пуст. Запустите seed.", 500);
  }

  const anna = await prisma.user.upsert({
    where: { email: ANNA_EMAIL },
    update: {},
    create: {
      id: ANNA_ID,
      kind: "individual",
      email: ANNA_EMAIL,
      fullName: "Anna Nowak",
      roles: [],
      passwordHash: "demo",
    },
  });
  const dispatcher = await prisma.user.upsert({
    where: { email: DISPATCHER_EMAIL },
    update: {},
    create: {
      id: DISPATCHER_ID,
      kind: "individual",
      email: DISPATCHER_EMAIL,
      fullName: "Ola Wisniewska",
      roles: [],
      passwordHash: "demo",
    },
  });

  await prisma.profile.upsert({
    where: { id: INDIVIDUAL_ID },
    update: {},
    create: {
      id: INDIVIDUAL_ID,
      type: "INDIVIDUAL",
      ownerUserId: anna.id,
      name: "Anna Nowak",
      verificationStatus: "UNVERIFIED",
    },
  });
  await prisma.profile.upsert({
    where: { id: COMPANY_ID },
    update: {},
    create: {
      id: COMPANY_ID,
      type: "LEGAL_ENTITY",
      ownerUserId: anna.id,
      name: "Nowak Taxi",
      verificationStatus: "VERIFIED",
    },
  });

  await prisma.profileMember.upsert({
    where: { profileId_userId: { profileId: INDIVIDUAL_ID, userId: anna.id } },
    update: {},
    create: {
      id: "mem_anna_individual",
      profileId: INDIVIDUAL_ID,
      userId: anna.id,
      memberRole: "OWNER",
      permissions: OWNER_PERMISSIONS,
    },
  });
  await prisma.profileMember.upsert({
    where: { profileId_userId: { profileId: COMPANY_ID, userId: anna.id } },
    update: {},
    create: {
      id: "mem_anna_company",
      profileId: COMPANY_ID,
      userId: anna.id,
      memberRole: "OWNER",
      permissions: OWNER_PERMISSIONS,
    },
  });
  await prisma.profileMember.upsert({
    where: { profileId_userId: { profileId: COMPANY_ID, userId: dispatcher.id } },
    update: {},
    create: {
      id: "mem_dispatcher",
      profileId: COMPANY_ID,
      userId: dispatcher.id,
      memberRole: "DISPATCHER",
      permissions: DISPATCHER_PERMISSIONS,
    },
  });

  await prisma.profileRole.upsert({
    where: { profileId_roleId: { profileId: INDIVIDUAL_ID, roleId: driver.id } },
    update: {},
    create: {
      id: "prl_anna_driver",
      profileId: INDIVIDUAL_ID,
      roleId: driver.id,
      status: "MODERATION",
    },
  });
  await prisma.profileRole.upsert({
    where: { profileId_roleId: { profileId: COMPANY_ID, roleId: partner.id } },
    update: {},
    create: {
      id: "prl_company_partner",
      profileId: COMPANY_ID,
      roleId: partner.id,
      status: "ACTIVE",
    },
  });

  return anna.id;
}

function asProfileType(value: string): ProfileType {
  if (value === "INDIVIDUAL" || value === "LEGAL_ENTITY") {
    return value;
  }
  throw new WorkspaceError("Неизвестный тип профиля", 500);
}

function asMemberRole(value: string): MemberRole {
  if (value === "OWNER" || value === "DISPATCHER" || value === "ACCOUNTANT" || value === "MECHANIC") {
    return value;
  }
  throw new WorkspaceError("Неизвестная роль участника", 500);
}

function asRoleCode(value: string): RoleCode | null {
  if (
    value === "DRIVER" ||
    value === "LESSOR" ||
    value === "TAXI_PARTNER" ||
    value === "CAR_SERVICE" ||
    value === "CAR_WASH" ||
    value === "INSURER"
  ) {
    return value;
  }
  return null;
}

function asRoleStatus(value: string): WorkspaceRole["status"] | null {
  if (value === "ACTIVE" || value === "SUSPENDED" || value === "MODERATION") {
    return value;
  }
  return null;
}

/**
 * Stores the signed-in person so later writes have a user row.
 * Does not open a profile: registration creates exactly one.
 */
async function ensureSessionUser(person: { id: string; email: string | null }): Promise<void> {
  try {
    await prisma.user.upsert({
      where: { id: person.id },
      update: person.email ? { email: person.email } : {},
      create: {
        id: person.id,
        kind: "individual",
        email: person.email,
        fullName: person.email,
        roles: [],
      },
    });
  } catch {
    await prisma.user.upsert({
      where: { id: person.id },
      update: {},
      create: {
        id: person.id,
        kind: "individual",
        roles: [],
      },
    });
  }
}

/** A signed-in person with no profile and no membership gets one individual profile, so the office can show verification. */
async function ensureOwnedProfile(user: { id: string; fullName: string | null; pesel: string | null }): Promise<void> {
  const [owned, memberships] = await Promise.all([
    prisma.profile.count({ where: { ownerUserId: user.id } }),
    prisma.profileMember.count({ where: { userId: user.id } }),
  ]);
  if (owned > 0 || memberships > 0) {
    return;
  }
  const rawName = (user.fullName ?? "").trim();
  const name = rawName.length === 0 || rawName.includes("@") ? "Частное лицо" : rawName;
  try {
    await prisma.profile.create({
      data: {
        type: "INDIVIDUAL",
        ownerUserId: user.id,
        name,
        isAnonymous: !user.pesel,
        hasPesel: Boolean(user.pesel),
        members: {
          create: {
            id: randomUUID(),
            userId: user.id,
            memberRole: "OWNER",
            permissions: [...OWNER_PERMISSIONS],
          },
        },
      },
    });
  } catch {
    // A parallel request already opened the profile.
  }
}

/** Workspaces of the signed-in user. */
export async function listWorkspaceViews(person: { id: string; email: string | null }): Promise<{
  userId: string;
  fullName: string;
  workspaces: WorkspaceView[];
}> {
  await ensureSessionUser(person);
  const id = person.id;
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) {
    throw new WorkspaceError("Пользователь не найден", 404);
  }
  await ensureOwnedProfile(user);

  const [memberships, owned] = await Promise.all([
    prisma.profileMember.findMany({
      where: { userId: user.id },
      include: { profile: { include: { profileRoles: { include: { role: true } } } } },
    }),
    prisma.profile.findMany({
      where: { ownerUserId: user.id },
      include: { profileRoles: { include: { role: true } } },
    }),
  ]);

  const memberRoleByProfile = new Map(memberships.map((member) => [member.profileId, member.memberRole]));
  const permissionsByProfile = new Map(memberships.map((member) => [member.profileId, member.permissions]));
  const profiles = new Map(owned.map((profile) => [profile.id, profile]));
  for (const member of memberships) {
    profiles.set(member.profile.id, member.profile);
  }

  const workspaces = [...profiles.values()].map((profile) => {
    const roles: WorkspaceRole[] = [];
    for (const link of profile.profileRoles) {
      const code = asRoleCode(link.role.code);
      const status = asRoleStatus(link.status);
      if (code && status) {
        roles.push({ code, status });
      }
    }
    return describeWorkspace({
      profileId: profile.id,
      profileType: asProfileType(profile.type),
      profileName: profile.name,
      memberRole: asMemberRole(memberRoleByProfile.get(profile.id) ?? "OWNER"),
      roles,
      isAnonymous: profile.isAnonymous,
      permissions: (permissionsByProfile.get(profile.id) ?? []).filter(
        (item): item is Permission =>
          item === "profile.read" ||
          item === "profile.update" ||
          item === "members.invite" ||
          item === "members.manage" ||
          item === "documents.upload" ||
          item === "documents.review" ||
          item === "cars.view" ||
          item === "cars.manage" ||
          item === "finance.read",
      ),
    });
  });

  return {
    userId: user.id,
    fullName: user.fullName ?? "",
    workspaces,
  };
}
