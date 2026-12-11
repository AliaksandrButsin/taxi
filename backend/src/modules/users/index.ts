/**
 * Account, profile, and workspace skeleton.
 * Passengers still have no account and review a car by QR.
 * The older registerIndividual / registerLegalEntity calls stay so cars and inspections keep working.
 */

import { decodePesel, normalizeNip, type PeselSex } from "../../pesel";
import type {
  CreateProfileInput,
  CreateUserInput,
  DocumentId,
  DocumentRecord,
  DocumentStatus,
  DocumentType,
  InviteMemberInput,
  MemberRole,
  Permission,
  Profile,
  ProfileId,
  ProfileMember,
  ProfileMemberId,
  ProfileRoleId,
  ProfileRoleLink,
  ProfileRoleStatus,
  ProfileType,
  RoleCode,
  RoleDefinition,
  RoleId,
  UploadDocumentInput,
  UserAccount,
  UserId,
  VerificationStatus,
  Workspace,
  WorkspaceRole,
  WorkspaceView,
} from "./types";

export type {
  CreateProfileInput,
  CreateUserInput,
  DocumentId,
  DocumentRecord,
  DocumentStatus,
  DocumentType,
  InviteMemberInput,
  MemberRole,
  Permission,
  Profile,
  ProfileId,
  ProfileMember,
  ProfileMemberId,
  ProfileRoleId,
  ProfileRoleLink,
  ProfileRoleStatus,
  ProfileType,
  RoleCode,
  RoleDefinition,
  RoleId,
  UploadDocumentInput,
  UserAccount,
  UserId,
  VerificationStatus,
  Workspace,
  WorkspaceRole,
  WorkspaceView,
} from "./types";

export const ROLE_CATALOG: readonly RoleDefinition[] = [
  { id: "role_driver", code: "DRIVER", allowedProfileType: "INDIVIDUAL" },
  { id: "role_lessor", code: "LESSOR", allowedProfileType: "BOTH" },
  { id: "role_taxi_partner", code: "TAXI_PARTNER", allowedProfileType: "BOTH" },
  { id: "role_car_service", code: "CAR_SERVICE", allowedProfileType: "LEGAL_ENTITY" },
  { id: "role_car_wash", code: "CAR_WASH", allowedProfileType: "LEGAL_ENTITY" },
  { id: "role_insurer", code: "INSURER", allowedProfileType: "LEGAL_ENTITY" },
];

const ALL_PERMISSIONS: readonly Permission[] = [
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

const MEMBER_PERMISSIONS: Readonly<Record<MemberRole, readonly Permission[]>> = {
  OWNER: ALL_PERMISSIONS,
  DISPATCHER: ["profile.read", "cars.view", "cars.manage", "documents.upload"],
  ACCOUNTANT: ["profile.read", "finance.read", "documents.upload"],
  MECHANIC: ["profile.read", "cars.view", "cars.manage"],
};

/** Owner of a profile opened without PESEL. Viewing only. */
export const ANONYMOUS_PERMISSIONS: readonly Permission[] = ["profile.read", "cars.view"];

/** Roles that need a PESEL on an individual profile. */
export const IDENTIFICATION_ROLES: readonly RoleCode[] = [
  "DRIVER",
  "LESSOR",
  "TAXI_PARTNER",
  "CAR_SERVICE",
  "CAR_WASH",
  "INSURER",
];

/** Older individual flags kept for the car skeleton. */
export const INDIVIDUAL_ROLES = ["driver", "owner"] as const;
export type IndividualRole = (typeof INDIVIDUAL_ROLES)[number];

export const SERVICE_TYPES = ["мойка", "шиномонтаж", "осмотр", "озонация"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export interface IndividualAccount {
  readonly kind: "individual";
  readonly id: UserId;
  readonly fullName: string;
  readonly email: string;
  readonly phone?: string;
  readonly roles: readonly IndividualRole[];
  readonly createdAt: string;
}

export interface LegalEntityAccount {
  readonly kind: "legal_entity";
  readonly id: UserId;
  readonly companyName: string;
  readonly services: readonly ServiceType[];
  readonly stationAddress?: string;
  /** Always false here. Connection is paid outside this skeleton. */
  readonly connectionPaid: false;
  readonly createdAt: string;
}

export type RegisteredUser = IndividualAccount | LegalEntityAccount;

export interface RegisterIndividualInput {
  fullName: string;
  email: string;
  roles: readonly IndividualRole[];
  phone?: string;
}

export interface RegisterLegalEntityInput {
  companyName: string;
  services?: readonly ServiceType[];
  stationAddress?: string;
}

export const userRoutes = {
  "POST /users/individuals": "registerIndividual",
  "POST /users/services": "registerLegalEntity",
  "GET /users/:id": "getUser",
  "POST /accounts": "createUser",
  "POST /profiles": "createProfile",
  "POST /profiles/:id/roles": "attachRole",
  "POST /profiles/:id/roles/:roleId/activate": "activateRole",
  "GET /profiles/:id/members": "listMembers",
  "POST /profiles/:id/members": "inviteMember",
  "PATCH /profiles/:id/members/:memberId": "changeMemberRole",
  "DELETE /profiles/:id/members/:memberId": "removeMember",
  "POST /profiles/:id/documents": "createDocument",
  "GET /profiles/:id/documents": "getDocumentsByProfile",
  "GET /users/:id/workspaces": "getWorkspaces",
} as const;

const users = new Map<UserId, UserAccount>();
const emails = new Map<string, UserId>();
const profiles = new Map<ProfileId, Profile>();
const members = new Map<ProfileMemberId, ProfileMember>();
const roleLinks = new Map<ProfileRoleId, ProfileRoleLink>();
const documents = new Map<DocumentId, DocumentRecord>();
const legacyServices = new Map<UserId, { services: readonly ServiceType[]; stationAddress?: string }>();

let userSequence = 0;
let profileSequence = 0;
let memberSequence = 0;
let linkSequence = 0;
let documentSequence = 0;

function nextUserId(): UserId {
  userSequence += 1;
  return `usr_${userSequence.toString(36)}`;
}

function nextProfileId(): ProfileId {
  profileSequence += 1;
  return `prf_${profileSequence.toString(36)}`;
}

function nextMemberId(): ProfileMemberId {
  memberSequence += 1;
  return `mem_${memberSequence.toString(36)}`;
}

function nextLinkId(): ProfileRoleId {
  linkSequence += 1;
  return `prl_${linkSequence.toString(36)}`;
}

function nextDocumentId(): DocumentId {
  documentSequence += 1;
  return `doc_${documentSequence.toString(36)}`;
}

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${field} is required`);
  }
  return trimmed;
}

function normalizeEmail(value: string): string {
  const email = requiredText(value, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("email is invalid");
  }
  return email;
}

function normalizeIban(value: string | null | undefined): string | null {
  if (value == null || value.trim().length === 0) {
    return null;
  }
  const iban = value.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban)) {
    throw new Error("iban is invalid");
  }
  return iban;
}

function uniqueAllowed<T extends string>(values: readonly T[], allowed: readonly T[], field: string): T[] {
  const unique: T[] = [];
  for (const value of values) {
    if (!(allowed as readonly string[]).includes(value)) {
      throw new Error(`Unknown ${field}: ${String(value)}`);
    }
    if (!unique.includes(value)) {
      unique.push(value);
    }
  }
  return unique;
}

function assertIdentifiedForRole(profile: Profile, roleCode: RoleCode): void {
  if (profile.isAnonymous && roleRequiresIdentification(roleCode)) {
    throw new Error("A profile without PESEL cannot activate this role");
  }
}

function roleByCode(code: RoleCode): RoleDefinition {
  const role = ROLE_CATALOG.find((item) => item.code === code);
  if (!role) {
    throw new Error(`Unknown role: ${code}`);
  }
  return role;
}

function roleById(roleId: RoleId): RoleDefinition {
  const role = ROLE_CATALOG.find((item) => item.id === roleId);
  if (!role) {
    throw new Error(`Unknown role: ${roleId}`);
  }
  return role;
}

/** Creates a login account. The password is stored only as the hash the caller already computed. */
export function createUser(input: CreateUserInput): UserAccount {
  const email = normalizeEmail(input.email);
  if (emails.has(email)) {
    throw new Error("email is already registered");
  }
  const id = input.id == null || input.id.trim().length === 0 ? nextUserId() : input.id.trim();
  if ([...users.values()].some((account) => account.id === id)) {
    throw new Error("user already exists");
  }
  const account: UserAccount = {
    id,
    email,
    phone: input.phone == null || input.phone.trim().length === 0 ? null : requiredText(input.phone, "phone"),
    passwordHash: requiredText(input.passwordHash, "passwordHash"),
    fullName: requiredText(input.fullName, "fullName"),
    isPlatformAdmin: input.isPlatformAdmin === true,
    createdAt: new Date().toISOString(),
  };
  users.set(account.id, account);
  emails.set(email, account.id);
  return account;
}

/** Opens a profile owned by the user. A user can have one individual profile and many companies. */
export function createProfile(input: CreateProfileInput): Profile {
  const owner = requireAccount(input.ownerUserId);
  if (input.type === "INDIVIDUAL" && findIndividualProfile(owner.id)) {
    throw new Error("This user already has an individual profile");
  }
  const isAnonymous = input.type === "INDIVIDUAL" && input.isAnonymous === true;
  const hasPesel = input.type === "INDIVIDUAL" && input.hasPesel === true;
  if (isAnonymous && hasPesel) {
    throw new Error("An anonymous profile cannot have a PESEL");
  }
  const profile: Profile = {
    id: nextProfileId(),
    type: input.type,
    ownerUserId: owner.id,
    name: requiredText(input.name, "name"),
    taxId: input.taxId == null || input.taxId.trim().length === 0 ? null : requiredText(input.taxId, "taxId"),
    iban: normalizeIban(input.iban),
    verificationStatus: "UNVERIFIED",
    isAnonymous,
    hasPesel,
    createdAt: new Date().toISOString(),
  };
  profiles.set(profile.id, profile);
  addMemberRecord(profile.id, owner.id, "OWNER");
  return profile;
}

/**
 * Returns whether this profile type is allowed to enable the role.
 * Does not check verification or an existing link.
 */
export function profileCanHaveRole(profileId: ProfileId, roleCode: RoleCode): boolean {
  const profile = profiles.get(profileId);
  if (!profile) {
    return false;
  }
  if (profile.isAnonymous && roleRequiresIdentification(roleCode)) {
    return false;
  }
  const allowed = roleByCode(roleCode).allowedProfileType;
  return allowed === "BOTH" || allowed === profile.type;
}

/** True for driver, lessor, and the other catalog roles that need a full identity. */
export function roleRequiresIdentification(roleCode: RoleCode): boolean {
  return IDENTIFICATION_ROLES.includes(roleCode);
}

/** Creates a profile-role link and always leaves it in MODERATION until activateRole. */
export function attachRole(profileId: ProfileId, roleCode: RoleCode): ProfileRoleLink {
  const profile = requireProfile(profileId);
  assertIdentifiedForRole(profile, roleCode);
  if (!profileCanHaveRole(profile.id, roleCode)) {
    throw new Error(`${roleCode} is not allowed on a ${profile.type} profile`);
  }
  const role = roleByCode(roleCode);
  const existing = findRoleLink(profile.id, role.id);
  if (existing) {
    return existing;
  }
  const link: ProfileRoleLink = {
    id: nextLinkId(),
    profileId: profile.id,
    roleId: role.id,
    status: "MODERATION",
    createdAt: new Date().toISOString(),
  };
  roleLinks.set(link.id, link);
  return link;
}

/**
 * Moves a moderated role to ACTIVE.
 * Allowed for a platform admin, or for a profile manager after the profile is VERIFIED.
 */
export function activateRole(profileRoleId: ProfileRoleId, actorUserId: UserId): ProfileRoleLink {
  const link = roleLinks.get(profileRoleId);
  if (!link) {
    throw new Error(`Profile role not found: ${profileRoleId}`);
  }
  const profile = requireProfile(link.profileId);
  assertIdentifiedForRole(profile, roleById(link.roleId).code);
  const actor = requireAccount(actorUserId);
  const profileVerified = profile.verificationStatus === "VERIFIED";
  const manager = profile.ownerUserId === actor.id || hasPermission(profile.id, actor.id, "profile.update");
  if (!actor.isPlatformAdmin && !(profileVerified && manager)) {
    throw new Error("Only an admin, or a manager of a verified profile, can activate a role");
  }
  if (link.status === "ACTIVE") {
    return link;
  }
  const updated: ProfileRoleLink = { ...link, status: "ACTIVE" };
  roleLinks.set(link.id, updated);
  return updated;
}

/** Same transition as activateRole. */
export function approveRole(profileRoleId: ProfileRoleId, actorUserId: UserId): ProfileRoleLink {
  return activateRole(profileRoleId, actorUserId);
}

export interface MemberDirectoryEntry {
  readonly id: string;
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly memberRole: MemberRole;
  readonly permissions: readonly Permission[];
}

/** Employees of one profile: name, role, and the permissions that role carries. */
export function listMembers(profileId: ProfileId): readonly MemberDirectoryEntry[] {
  requireProfile(profileId);
  const rank: Record<MemberRole, number> = {
    OWNER: 0,
    DISPATCHER: 1,
    ACCOUNTANT: 2,
    MECHANIC: 3,
  };
  return [...members.values()]
    .filter((member) => member.profileId === profileId)
    .map((member) => toDirectoryEntry(member))
    .sort(
      (left, right) =>
        rank[left.memberRole] - rank[right.memberRole] || left.fullName.localeCompare(right.fullName, "ru"),
    );
}

/**
 * Finds or creates a login by email, then invites that person with inviteMember.
 * The new account is not an owner. fullName falls back to the email.
 */
export function inviteMemberByEmail(input: {
  profileId: ProfileId;
  actorUserId: UserId;
  email: string;
  memberRole: Exclude<MemberRole, "OWNER">;
  fullName?: string;
}): MemberDirectoryEntry {
  const email = normalizeEmail(input.email);
  const existingId = emails.get(email);
  const memberUserId =
    existingId ??
    createUser({
      email,
      fullName: input.fullName && input.fullName.trim().length > 0 ? input.fullName : email,
      passwordHash: "invited",
    }).id;
  return toDirectoryEntry(
    inviteMember({
      profileId: input.profileId,
      actorUserId: input.actorUserId,
      memberUserId,
      memberRole: input.memberRole,
    }),
  );
}

/**
 * Copies a company and its members into the in-memory store once.
 * Later reads and inviteMember see the same profile id the HTTP API uses.
 */
export function adoptCompanySnapshot(input: {
  profile: Profile;
  people: readonly { user: UserAccount; member: ProfileMember }[];
}): void {
  if (!profiles.has(input.profile.id)) {
    profiles.set(input.profile.id, input.profile);
  }
  for (const person of input.people) {
    const stored = adoptUser(person.user);
    const existing = findMember(input.profile.id, stored.id);
    const next: ProfileMember = { ...person.member, userId: stored.id };
    if (existing && existing.id !== next.id) {
      members.delete(existing.id);
    }
    members.set(next.id, next);
  }
}

function adoptUser(account: UserAccount): UserAccount {
  const known = emails.get(normalizeEmail(account.email));
  if (known) {
    return requireAccount(known);
  }
  const email = normalizeEmail(account.email);
  users.set(account.id, { ...account, email });
  emails.set(email, account.id);
  return requireAccount(account.id);
}

function toDirectoryEntry(member: ProfileMember): MemberDirectoryEntry {
  const user = requireAccount(member.userId);
  return {
    id: member.id,
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    memberRole: member.memberRole,
    permissions: member.permissions,
  };
}

/** Invites an existing user into a legal-entity profile. The caller must be allowed to invite members. */
export function inviteMember(input: InviteMemberInput): ProfileMember {
  const profile = requireProfile(input.profileId);
  if (profile.type !== "LEGAL_ENTITY") {
    throw new Error("Only a legal entity can invite employees");
  }
  if (!hasPermission(profile.id, input.actorUserId, "members.invite")) {
    throw new Error("Not allowed to invite members");
  }
  requireAccount(input.memberUserId);
  if (input.memberUserId === profile.ownerUserId) {
    throw new Error("The profile owner is already a member");
  }
  const existing = findMember(profile.id, input.memberUserId);
  if (existing) {
    throw new Error("This user is already a member of the profile");
  }
  return addMemberRecord(profile.id, input.memberUserId, input.memberRole);
}

/**
 * Changes an employee role. The owner cannot be changed.
 * The actor must be the owner or hold members.manage / members.invite.
 */
export function changeMemberRole(
  profileId: ProfileId,
  actorUserId: UserId,
  memberId: ProfileMemberId,
  memberRole: Exclude<MemberRole, "OWNER">,
): MemberDirectoryEntry {
  return updateMemberAccess({ profileId, actorUserId, memberId, memberRole });
}

/**
 * Sets an employee's role and permission list.
 * Omitted permissions fall back to that role's default set.
 * Unknown permission names are rejected. The owner cannot be edited.
 */
export function updateMemberAccess(input: {
  profileId: ProfileId;
  actorUserId: UserId;
  memberId: ProfileMemberId;
  memberRole: Exclude<MemberRole, "OWNER">;
  permissions?: readonly string[];
}): MemberDirectoryEntry {
  const member = requireManagedMember(input.profileId, input.actorUserId, input.memberId);
  const profile = requireProfile(input.profileId);
  if (member.memberRole === "OWNER" || member.userId === profile.ownerUserId) {
    throw new Error("The owner role cannot be changed");
  }
  const permissions = normalizePermissions(input.permissions ?? MEMBER_PERMISSIONS[input.memberRole]);
  const updated: ProfileMember = {
    ...member,
    memberRole: input.memberRole,
    permissions,
  };
  members.set(member.id, updated);
  return toDirectoryEntry(updated);
}

function normalizePermissions(values: readonly string[]): Permission[] {
  const unique: Permission[] = [];
  for (const value of values) {
    if (!(ALL_PERMISSIONS as readonly string[]).includes(value)) {
      throw new Error(`Unknown permission: ${value}`);
    }
    const permission = value as Permission;
    if (!unique.includes(permission)) {
      unique.push(permission);
    }
  }
  return unique;
}

/**
 * Removes an employee from the profile. The owner stays.
 * The actor must be the owner or hold members.manage / members.invite.
 */
export function removeMember(profileId: ProfileId, actorUserId: UserId, memberId: ProfileMemberId): void {
  const member = requireManagedMember(profileId, actorUserId, memberId);
  const profile = requireProfile(profileId);
  if (member.memberRole === "OWNER" || member.userId === profile.ownerUserId) {
    throw new Error("The owner cannot be removed");
  }
  members.delete(member.id);
}

/** The actor must own the profile or be one of its members. */
export function assertCanReadProfile(profileId: ProfileId, actorUserId: UserId): void {
  const profile = requireProfile(profileId);
  if (!users.has(actorUserId)) {
    throw new Error("Not allowed to view members");
  }
  if (profile.ownerUserId === actorUserId || findMember(profile.id, actorUserId)) {
    return;
  }
  throw new Error("Not allowed to view members");
}

function requireManagedMember(profileId: ProfileId, actorUserId: UserId, memberId: ProfileMemberId): ProfileMember {
  const profile = requireProfile(profileId);
  if (profile.type !== "LEGAL_ENTITY") {
    throw new Error("Only a legal entity can manage employees");
  }
  if (
    !hasPermission(profile.id, actorUserId, "members.manage") &&
    !hasPermission(profile.id, actorUserId, "members.invite")
  ) {
    throw new Error("Not allowed to manage members");
  }
  const member = members.get(memberId);
  if (!member || member.profileId !== profileId) {
    throw new Error("Member not found");
  }
  return member;
}

/** Stores a KYC/KYB file for a profile. Review starts as PENDING. */
export function createDocument(input: UploadDocumentInput): DocumentRecord {
  const profile = requireProfile(input.profileId);
  if (!hasPermission(profile.id, input.actorUserId, "documents.upload")) {
    throw new Error("Not allowed to upload documents");
  }
  const roleId = input.roleId ?? null;
  if (roleId !== null) {
    roleById(roleId);
    const linked = findRoleLink(profile.id, roleId);
    if (!linked) {
      throw new Error("roleId is not attached to this profile");
    }
  }
  const document: DocumentRecord = {
    id: nextDocumentId(),
    profileId: profile.id,
    roleId,
    docType: input.docType,
    fileUrl: requiredText(input.fileUrl, "fileUrl"),
    expiresAt: input.expiresAt ?? null,
    status: "PENDING",
    rejectionReason: null,
    createdAt: new Date().toISOString(),
  };
  documents.set(document.id, document);
  return document;
}

/** Alias of createDocument. */
export function uploadDocument(input: UploadDocumentInput): DocumentRecord {
  return createDocument(input);
}

/** Documents filed on a profile, oldest first. */
export function getDocumentsByProfile(profileId: ProfileId): readonly DocumentRecord[] {
  requireProfile(profileId);
  return [...documents.values()]
    .filter((document) => document.profileId === profileId)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

/** Documents filed for one role of a profile. Profile-wide documents are not included. */
export function getDocumentsByRole(profileId: ProfileId, roleId: RoleId): readonly DocumentRecord[] {
  roleById(roleId);
  return getDocumentsByProfile(profileId).filter((document) => document.roleId === roleId);
}

/**
 * Moves a profile through verification.
 * The owner may submit PENDING. Only a platform admin may verify or reject.
 */
export function setVerificationStatus(
  profileId: ProfileId,
  actorUserId: UserId,
  status: VerificationStatus,
): Profile {
  const profile = requireProfile(profileId);
  const actor = requireAccount(actorUserId);
  if (status === "VERIFIED" || status === "REJECTED") {
    if (!actor.isPlatformAdmin) {
      throw new Error("Only a platform admin can verify a profile");
    }
  } else if (profile.ownerUserId !== actor.id && !hasPermission(profile.id, actor.id, "profile.update")) {
    throw new Error("Not allowed to change verification");
  }
  const updated: Profile = { ...profile, verificationStatus: status };
  profiles.set(profile.id, updated);
  return updated;
}

/** Approves or rejects one uploaded document. Requires documents.review or platform admin. */
export function setDocumentStatus(
  documentId: DocumentId,
  actorUserId: UserId,
  status: DocumentStatus,
  rejectionReason?: string,
): DocumentRecord {
  const document = documents.get(documentId);
  if (!document) {
    throw new Error(`Document not found: ${documentId}`);
  }
  const actor = requireAccount(actorUserId);
  if (!actor.isPlatformAdmin && !hasPermission(document.profileId, actor.id, "documents.review")) {
    throw new Error("Not allowed to review documents");
  }
  if (status === "REJECTED" && (rejectionReason == null || rejectionReason.trim().length === 0)) {
    throw new Error("rejectionReason is required");
  }
  const updated: DocumentRecord = {
    ...document,
    status,
    rejectionReason: status === "REJECTED" ? requiredText(rejectionReason ?? "", "rejectionReason") : null,
  };
  documents.set(document.id, updated);
  return updated;
}

/**
 * Profiles the user owns or belongs to.
 * Each item includes that user's memberRole, ACTIVE roles, and roles still available to attach.
 */
export function getWorkspaces(userId: UserId): readonly Workspace[] {
  requireAccount(userId);
  const result: Workspace[] = [];
  for (const profile of profiles.values()) {
    const member = findMember(profile.id, userId);
    if (profile.ownerUserId !== userId && !member) {
      continue;
    }
    const roles = rolesForProfile(profile.id);
    const { activeRoles, availableRoles } = splitWorkspaceRoles(profile.type, roles, profile.isAnonymous);
    result.push({
      profile,
      memberRole: member?.memberRole ?? "OWNER",
      roles,
      activeRoles,
      availableRoles,
    });
  }
  return result;
}

/** Alias of getWorkspaces. */
export function listWorkspaces(userId: UserId): readonly Workspace[] {
  return getWorkspaces(userId);
}

/**
 * Same workspaces as getWorkspaces, trimmed to the fields the header switcher renders.
 * id is the profile id: one user has one membership per profile.
 */
export function getWorkspaceViews(userId: UserId): readonly WorkspaceView[] {
  return getWorkspaces(userId).map((workspace) =>
    describeWorkspace({
      profileId: workspace.profile.id,
      profileType: workspace.profile.type,
      profileName: workspace.profile.name,
      memberRole: workspace.memberRole,
      roles: workspace.roles,
      permissions: findMember(workspace.profile.id, userId)?.permissions ?? [],
      isAnonymous: workspace.profile.isAnonymous,
    }),
  );
}

/** Builds one switcher row from a profile, the caller's member role, and the linked roles. */
export function describeWorkspace(input: {
  profileId: string;
  profileType: ProfileType;
  profileName: string;
  memberRole: MemberRole;
  roles: readonly WorkspaceRole[];
  permissions?: readonly Permission[];
  isAnonymous?: boolean;
}): WorkspaceView {
  const isAnonymous = input.isAnonymous === true;
  const { activeRoles, availableRoles } = splitWorkspaceRoles(input.profileType, input.roles, isAnonymous);
  return {
    id: input.profileId,
    profile: {
      id: input.profileId,
      type: input.profileType,
      name: input.profileName,
    },
    memberRole: input.memberRole,
    roles: input.roles,
    activeRoles,
    availableRoles,
    permissions: input.permissions ?? [],
    isAnonymous,
  };
}

function splitWorkspaceRoles(
  profileType: ProfileType,
  roles: readonly WorkspaceRole[],
  isAnonymous = false,
): { activeRoles: RoleCode[]; availableRoles: RoleCode[] } {
  const linked = new Set(roles.map((role) => role.code));
  return {
    activeRoles: roles.filter((role) => role.status === "ACTIVE").map((role) => role.code),
    availableRoles: ROLE_CATALOG.filter(
      (role) =>
        (role.allowedProfileType === "BOTH" || role.allowedProfileType === profileType) &&
        !linked.has(role.code) &&
        !(isAnonymous && roleRequiresIdentification(role.code)),
    ).map((role) => role.code),
  };
}

/**
 * True when the user may read cars of this profile.
 * Passes for a platform admin, the owner, any member, or a holder of cars.view / cars.manage.
 */
export function canViewProfileCars(profileId: ProfileId, userId: UserId): boolean {
  const profile = profiles.get(profileId);
  const user = users.get(userId);
  if (!profile || !user) {
    return false;
  }
  if (
    hasPermission(profile.id, user.id, "cars.view") ||
    hasPermission(profile.id, user.id, "cars.manage")
  ) {
    return true;
  }
  return findMember(profile.id, user.id) !== undefined;
}

/** True when the user owns the profile, is a platform admin, or holds this permission string. */
export function hasPermission(profileId: ProfileId, userId: UserId, permission: string): boolean {
  const profile = profiles.get(profileId);
  const user = users.get(userId);
  if (!profile || !user) {
    return false;
  }
  if (user.isPlatformAdmin) {
    return true;
  }
  if (profile.ownerUserId === user.id) {
    if (!profile.isAnonymous) {
      return true;
    }
    return (ANONYMOUS_PERMISSIONS as readonly string[]).includes(permission);
  }
  const member = findMember(profile.id, user.id);
  return member?.permissions.some((item) => item === permission) ?? false;
}

/** Checks that a car can be registered to this profile by this user, and enables LESSOR when needed. */
export function assertCarOwnerProfile(profileId: ProfileId, actorUserId: UserId): ProfileId {
  const profile = requireProfile(profileId);
  if (profile.verificationStatus === "REJECTED") {
    throw new Error("A rejected profile cannot own a car");
  }
  if (!hasPermission(profile.id, actorUserId, "cars.manage")) {
    throw new Error("Not allowed to register a car for this profile");
  }
  if (!profileCanHaveRole(profile.id, "LESSOR")) {
    throw new Error("This profile cannot own a car");
  }
  attachRole(profile.id, "LESSOR");
  return profile.id;
}

/** Individual profile owned by the user, when one exists. */
export function findIndividualProfile(userId: UserId): Profile | undefined {
  return [...profiles.values()].find((profile) => profile.ownerUserId === userId && profile.type === "INDIVIDUAL");
}

export function getAccount(id: UserId): UserAccount | undefined {
  return users.get(id);
}

export function requireAccount(id: UserId): UserAccount {
  const user = users.get(id);
  if (!user) {
    throw new Error(`User not found: ${id}`);
  }
  return user;
}

export function getProfile(id: ProfileId): Profile | undefined {
  return profiles.get(id);
}

export function requireProfile(id: ProfileId): Profile {
  const profile = profiles.get(id);
  if (!profile) {
    throw new Error(`Profile not found: ${id}`);
  }
  return profile;
}

export function listRoleCatalog(): readonly RoleDefinition[] {
  return ROLE_CATALOG;
}

export interface RegisterAccountInput {
  id: UserId;
  email: string;
  passwordHash?: string;
  personType: ProfileType;
  pesel?: string | null;
  noPesel?: boolean;
  nip?: string | null;
  companyName?: string | null;
  companyAddress?: string | null;
  workingAddress?: string | null;
  registrationDate?: string | null;
  vatStatus?: string | null;
  vatRegon?: string | null;
}

export interface RegisteredAccount {
  readonly user: UserAccount;
  readonly profile: Profile;
  readonly member: ProfileMember;
  readonly identity: {
    readonly kind: "individual" | "legal_entity";
    readonly pesel: string | null;
    readonly birthDate: string | null;
    readonly sex: PeselSex | null;
    readonly nip: string | null;
    readonly companyName: string | null;
    readonly vatStatus: string | null;
    readonly vatAddress: string | null;
    readonly vatWorkingAddress: string | null;
    readonly vatRegistrationDate: string | null;
    readonly vatRegon: string | null;
  };
}

/**
 * Creates the login user and their first profile.
 * An individual needs a valid PESEL, unless noPesel is set.
 * A company needs a valid NIP and the company name taken from the VAT whitelist.
 */
export function registerAccount(input: RegisterAccountInput): RegisteredAccount {
  if (input.personType === "LEGAL_ENTITY") {
    return registerLegalAccount(input);
  }
  if (input.personType !== "INDIVIDUAL") {
    throw new Error("personType is invalid");
  }
  return registerIndividualAccount(input);
}

function registerIndividualAccount(input: RegisterAccountInput): RegisteredAccount {
  const identified = input.noPesel !== true;
  let pesel: string | null = null;
  let birthDate: string | null = null;
  let sex: PeselSex | null = null;
  if (!identified) {
    if (input.pesel != null && input.pesel.trim().length > 0) {
      throw new Error("PESEL must be empty when noPesel is set");
    }
  } else {
    if (input.pesel == null || input.pesel.trim().length === 0) {
      throw new Error("PESEL is required");
    }
    const decoded = decodePesel(input.pesel);
    if (!decoded.ok) {
      throw new Error("PESEL is invalid");
    }
    pesel = input.pesel.replace(/\D/g, "");
    birthDate = decoded.birthDate;
    sex = decoded.sex;
  }
  const user = createUser({
    id: input.id,
    email: input.email,
    fullName: "Физическое лицо",
    passwordHash: input.passwordHash ?? "supabase",
  });
  const profile = createProfile({
    ownerUserId: user.id,
    type: "INDIVIDUAL",
    name: "Физическое лицо",
    isAnonymous: !identified,
    hasPesel: identified,
  });
  const member = findMember(profile.id, user.id);
  if (!member) {
    throw new Error("Owner membership was not created");
  }
  return {
    user,
    profile,
    member,
    identity: {
      kind: "individual",
      pesel,
      birthDate,
      sex,
      nip: null,
      companyName: null,
      vatStatus: null,
      vatAddress: null,
      vatWorkingAddress: null,
      vatRegistrationDate: null,
      vatRegon: null,
    },
  };
}

function registerLegalAccount(input: RegisterAccountInput): RegisteredAccount {
  if (input.nip == null || input.nip.trim().length === 0) {
    throw new Error("NIP is required");
  }
  const nip = normalizeNip(input.nip);
  if (!nip) {
    throw new Error("NIP is invalid");
  }
  const companyName = requiredText(input.companyName ?? "", "companyName");
  const user = createUser({
    id: input.id,
    email: input.email,
    fullName: companyName,
    passwordHash: input.passwordHash ?? "supabase",
  });
  const profile = createProfile({
    ownerUserId: user.id,
    type: "LEGAL_ENTITY",
    name: companyName,
    taxId: nip,
  });
  const member = findMember(profile.id, user.id);
  if (!member) {
    throw new Error("Owner membership was not created");
  }
  return {
    user,
    profile,
    member,
    identity: {
      kind: "legal_entity",
      pesel: null,
      birthDate: null,
      sex: null,
      nip,
      companyName,
      vatStatus: input.vatStatus ?? null,
      vatAddress: input.companyAddress ?? null,
      vatWorkingAddress: input.workingAddress?.trim() ? input.workingAddress.trim() : null,
      vatRegistrationDate: input.registrationDate?.trim() ? input.registrationDate.trim() : null,
      vatRegon: input.vatRegon ?? null,
    },
  };
}

export function registerIndividual(input: RegisterIndividualInput): IndividualAccount {
  const roles = uniqueAllowed(input.roles, INDIVIDUAL_ROLES, "individual role");
  if (roles.length === 0) {
    throw new Error("An individual account needs at least one role");
  }
  const account = createUser({
    email: input.email,
    fullName: input.fullName,
    passwordHash: "legacy",
    phone: input.phone,
  });
  const profile = createProfile({
    ownerUserId: account.id,
    type: "INDIVIDUAL",
    name: account.fullName,
  });
  if (roles.includes("driver")) {
    attachRole(profile.id, "DRIVER");
  }
  if (roles.includes("owner")) {
    attachRole(profile.id, "LESSOR");
  }
  return toIndividualAccount(account);
}

export function registerLegalEntity(input: RegisterLegalEntityInput): LegalEntityAccount {
  const companyName = requiredText(input.companyName, "companyName");
  const services = uniqueAllowed(input.services ?? [], SERVICE_TYPES, "service type");
  const account = createUser({
    email: legacyCompanyEmail(companyName),
    fullName: companyName,
    passwordHash: "legacy",
  });
  const profile = createProfile({
    ownerUserId: account.id,
    type: "LEGAL_ENTITY",
    name: companyName,
  });
  const roleCodes = new Set<RoleCode>();
  for (const service of services) {
    roleCodes.add(service === "мойка" ? "CAR_WASH" : "CAR_SERVICE");
  }
  for (const code of roleCodes) {
    attachRole(profile.id, code);
  }
  const stationAddress =
    input.stationAddress === undefined ? undefined : requiredText(input.stationAddress, "stationAddress");
  legacyServices.set(account.id, {
    services,
    ...(stationAddress === undefined ? {} : { stationAddress }),
  });
  return toLegalEntityAccount(account);
}

export function getUser(id: UserId): RegisteredUser | undefined {
  const account = users.get(id);
  if (!account) {
    return undefined;
  }
  if (findIndividualProfile(account.id)) {
    return toIndividualAccount(account);
  }
  if (legacyServices.has(account.id)) {
    return toLegalEntityAccount(account);
  }
  return undefined;
}

export function requireUser(id: UserId): RegisteredUser {
  const user = getUser(id);
  if (!user) {
    throw new Error(`User not found: ${id}`);
  }
  return user;
}

export function requireIndividual(id: UserId): IndividualAccount {
  const user = requireUser(id);
  if (user.kind !== "individual") {
    throw new Error("Only an individual account can own a taxi car");
  }
  return user;
}

/** Registering a car also records the lessor workspace on that person's individual profile. */
export function markAsCarOwner(id: UserId): IndividualAccount {
  const user = requireIndividual(id);
  const profile = findIndividualProfile(id);
  if (profile && !profileHasRole(profile.id, "LESSOR")) {
    attachRole(profile.id, "LESSOR");
  }
  return toIndividualAccount(requireAccount(user.id));
}

export function listUsers(): readonly RegisteredUser[] {
  return [...users.values()].flatMap((account) => {
    const legacy = getUser(account.id);
    return legacy ? [legacy] : [];
  });
}

function addMemberRecord(profileId: ProfileId, userId: UserId, memberRole: MemberRole): ProfileMember {
  const profile = profiles.get(profileId);
  const permissions =
    memberRole === "OWNER" && profile?.isAnonymous === true
      ? ANONYMOUS_PERMISSIONS
      : MEMBER_PERMISSIONS[memberRole];
  const member: ProfileMember = {
    id: nextMemberId(),
    profileId,
    userId,
    memberRole,
    permissions,
    createdAt: new Date().toISOString(),
  };
  members.set(member.id, member);
  return member;
}

function findMember(profileId: ProfileId, userId: UserId): ProfileMember | undefined {
  return [...members.values()].find((member) => member.profileId === profileId && member.userId === userId);
}

function findRoleLink(profileId: ProfileId, roleId: RoleId): ProfileRoleLink | undefined {
  return [...roleLinks.values()].find((link) => link.profileId === profileId && link.roleId === roleId);
}

function profileHasRole(profileId: ProfileId, code: RoleCode): boolean {
  const role = roleByCode(code);
  return findRoleLink(profileId, role.id) !== undefined;
}

function rolesForProfile(profileId: ProfileId): WorkspaceRole[] {
  return [...roleLinks.values()].flatMap((link) => {
    if (link.profileId !== profileId) {
      return [];
    }
    return [{ code: roleById(link.roleId).code, status: link.status }];
  });
}

function individualRolesOf(userId: UserId): IndividualRole[] {
  const profile = findIndividualProfile(userId);
  if (!profile) {
    return [];
  }
  const roles: IndividualRole[] = [];
  if (profileHasRole(profile.id, "DRIVER")) {
    roles.push("driver");
  }
  if (profileHasRole(profile.id, "LESSOR")) {
    roles.push("owner");
  }
  return roles;
}

function toIndividualAccount(account: UserAccount): IndividualAccount {
  return {
    kind: "individual",
    id: account.id,
    fullName: account.fullName,
    email: account.email,
    roles: individualRolesOf(account.id),
    createdAt: account.createdAt,
    ...(account.phone === null ? {} : { phone: account.phone }),
  };
}

function toLegalEntityAccount(account: UserAccount): LegalEntityAccount {
  const extra = legacyServices.get(account.id);
  return {
    kind: "legal_entity",
    id: account.id,
    companyName: account.fullName,
    services: extra?.services ?? [],
    connectionPaid: false,
    createdAt: account.createdAt,
    ...(extra?.stationAddress === undefined ? {} : { stationAddress: extra.stationAddress }),
  };
}

function legacyCompanyEmail(companyName: string): string {
  const slug = companyName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const base = `${slug.length > 0 ? slug : "company"}@legacy.local`;
  if (!emails.has(base)) {
    return base;
  }
  return `${slug}-${userSequence + 1}@legacy.local`;
}
