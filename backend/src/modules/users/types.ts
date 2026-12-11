/** Login account. One person has exactly one User. */

export type UserId = string;
export type ProfileId = string;
export type ProfileMemberId = string;
export type RoleId = string;
export type ProfileRoleId = string;
export type DocumentId = string;

export type ProfileType = "INDIVIDUAL" | "LEGAL_ENTITY";

export type VerificationStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";

export type RoleCode =
  | "DRIVER"
  | "LESSOR"
  | "TAXI_PARTNER"
  | "CAR_SERVICE"
  | "CAR_WASH"
  | "INSURER";

/** Which profile types may enable this workspace. */
export type AllowedProfileType = "INDIVIDUAL" | "LEGAL_ENTITY" | "BOTH";

export type ProfileRoleStatus = "ACTIVE" | "SUSPENDED" | "MODERATION";

export type MemberRole = "OWNER" | "DISPATCHER" | "ACCOUNTANT" | "MECHANIC";

export type Permission =
  | "profile.read"
  | "profile.update"
  | "members.invite"
  | "members.manage"
  | "documents.upload"
  | "documents.review"
  | "cars.view"
  | "cars.manage"
  | "finance.read";

export type DocumentType =
  | "ID_CARD"
  | "PESEL_PROOF"
  | "NIP_CERTIFICATE"
  | "REGISTRATION"
  | "LICENSE"
  | "INSURANCE"
  | "OTHER";

export type DocumentStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface UserAccount {
  readonly id: UserId;
  readonly email: string;
  readonly phone: string | null;
  readonly passwordHash: string;
  readonly fullName: string;
  readonly isPlatformAdmin: boolean;
  readonly createdAt: string;
}

/** Legal subject that owns deals. A user may have one individual profile and many companies. */
export interface Profile {
  readonly id: ProfileId;
  readonly type: ProfileType;
  readonly ownerUserId: UserId;
  readonly name: string;
  readonly taxId: string | null;
  readonly iban: string | null;
  readonly verificationStatus: VerificationStatus;
  /** Individual registered without PESEL. Identified roles stay blocked. */
  readonly isAnonymous: boolean;
  /** True when the individual profile was created with a valid PESEL. */
  readonly hasPesel: boolean;
  readonly createdAt: string;
}

export interface RoleDefinition {
  readonly id: RoleId;
  readonly code: RoleCode;
  readonly allowedProfileType: AllowedProfileType;
}

export interface ProfileRoleLink {
  readonly id: ProfileRoleId;
  readonly profileId: ProfileId;
  readonly roleId: RoleId;
  readonly status: ProfileRoleStatus;
  readonly createdAt: string;
}

/** Employee inside a legal-entity profile. The profile owner is also stored as OWNER. */
export interface ProfileMember {
  readonly id: ProfileMemberId;
  readonly profileId: ProfileId;
  readonly userId: UserId;
  readonly memberRole: MemberRole;
  readonly permissions: readonly Permission[];
  readonly createdAt: string;
}

export interface DocumentRecord {
  readonly id: DocumentId;
  readonly profileId: ProfileId;
  readonly roleId: RoleId | null;
  readonly docType: DocumentType;
  readonly fileUrl: string;
  readonly expiresAt: string | null;
  readonly status: DocumentStatus;
  readonly rejectionReason: string | null;
  readonly createdAt: string;
}

/** A profile the user can work in, plus the roles they can use there. */
export interface Workspace {
  readonly profile: Profile;
  readonly memberRole: MemberRole;
  readonly roles: readonly WorkspaceRole[];
  /** Role links that are already ACTIVE. */
  readonly activeRoles: readonly RoleCode[];
  /** Role codes this profile type may still attach. Already linked roles are excluded. */
  readonly availableRoles: readonly RoleCode[];
}

export interface WorkspaceRole {
  readonly code: RoleCode;
  readonly status: ProfileRoleStatus;
}

/** Workspace row the header switcher can render without the rest of the profile. */
export interface WorkspaceView {
  readonly id: string;
  readonly profile: {
    readonly id: string;
    readonly type: ProfileType;
    readonly name: string;
  };
  readonly memberRole: MemberRole;
  readonly roles: readonly WorkspaceRole[];
  readonly activeRoles: readonly RoleCode[];
  readonly availableRoles: readonly RoleCode[];
  /** Permissions of the current user inside this profile. */
  readonly permissions: readonly Permission[];
  /** Individual profile opened without PESEL. */
  readonly isAnonymous: boolean;
}

export interface CreateUserInput {
  email: string;
  fullName: string;
  passwordHash: string;
  /** Supabase user id. Omitted ids are generated inside this module. */
  id?: UserId;
  phone?: string | null;
  isPlatformAdmin?: boolean;
}

export interface CreateProfileInput {
  ownerUserId: UserId;
  type: ProfileType;
  name: string;
  taxId?: string | null;
  iban?: string | null;
  isAnonymous?: boolean;
  hasPesel?: boolean;
}

export interface InviteMemberInput {
  profileId: ProfileId;
  actorUserId: UserId;
  memberUserId: UserId;
  memberRole: Exclude<MemberRole, "OWNER">;
}

export interface UploadDocumentInput {
  profileId: ProfileId;
  actorUserId: UserId;
  docType: DocumentType;
  fileUrl: string;
  roleId?: RoleId | null;
  expiresAt?: string | null;
}
