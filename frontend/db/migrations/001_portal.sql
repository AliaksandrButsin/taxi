-- Additive tables for a database that does not already have the portal schema.
-- Existing Supabase tables are left untouched (create ... if not exists).

do $$ begin
  create type "UserKind" as enum ('individual', 'legal_entity');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type "ProfileType" as enum ('INDIVIDUAL', 'LEGAL_ENTITY');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type "VerificationStatus" as enum ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type "MemberRole" as enum ('OWNER', 'DISPATCHER', 'ACCOUNTANT', 'MECHANIC');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type "RoleCode" as enum ('DRIVER', 'LESSOR', 'TAXI_PARTNER', 'CAR_SERVICE', 'CAR_WASH', 'INSURER');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type "RoleStatus" as enum ('ACTIVE', 'SUSPENDED', 'MODERATION');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type "CarClass" as enum ('эконом', 'регуляр', 'первый');
exception when duplicate_object then null;
end $$;

create table if not exists "User" (
  id uuid primary key,
  kind "UserKind" not null,
  "fullName" text,
  email text unique,
  pesel text,
  nip text,
  "companyName" text,
  "birthDate" text,
  sex text,
  "vatName" text,
  "vatStatus" text,
  "vatAddress" text,
  "vatWorkingAddress" text,
  "vatRegistrationDate" text,
  "vatRegon" text,
  "vatFetchedAt" timestamptz
);

create table if not exists "Profile" (
  id text primary key,
  type "ProfileType" not null,
  "ownerUserId" uuid not null references "User" (id),
  name text not null,
  "verificationStatus" "VerificationStatus" not null default 'UNVERIFIED',
  "verificationComment" text,
  "isAnonymous" boolean not null default false,
  "hasPesel" boolean not null default false,
  "createdAt" timestamptz not null default now()
);

create table if not exists "ProfileMember" (
  id text primary key,
  "profileId" text not null references "Profile" (id) on delete cascade,
  "userId" uuid not null references "User" (id),
  "memberRole" "MemberRole" not null,
  permissions text[] not null default '{}',
  "createdAt" timestamptz not null default now(),
  unique ("profileId", "userId")
);

create table if not exists "Role" (
  id text primary key,
  code "RoleCode" not null unique
);

create table if not exists "ProfileRole" (
  id text primary key,
  "profileId" text not null references "Profile" (id) on delete cascade,
  "roleId" text not null references "Role" (id),
  status "RoleStatus" not null default 'MODERATION',
  unique ("profileId", "roleId")
);

create table if not exists "Car" (
  id text primary key,
  "ownerId" uuid not null references "User" (id),
  "ownerProfileId" text references "Profile" (id),
  make text not null,
  model text not null,
  year integer not null,
  vin text not null,
  "ownerName" text not null,
  "registrationNumber" text,
  "vehicleType" text,
  pesel text,
  "ownerPostalCode" text,
  "ownerCity" text,
  "ownerStreet" text,
  "ownerBuilding" text,
  "secondOwnerName" text,
  "secondOwnerPesel" text,
  "secondOwnerPostalCode" text,
  "secondOwnerCity" text,
  "secondOwnerStreet" text,
  "secondOwnerBuilding" text,
  "twoOwners" boolean not null default false,
  "vehicleUse" text,
  "registrationCertificatePhoto" text not null default '',
  "registrationCertificateBackPhoto" text,
  "ownerPassportPhoto" text not null default '',
  "carClass" "CarClass",
  "certificateId" text,
  "qrId" text,
  "photoFront" text,
  "photoSide" text,
  "photoRear" text,
  "photoInterior" text,
  "photoFrontLeft" text,
  "photoFrontRight" text,
  "photoRearLeft" text,
  "photoRearRight" text,
  "photoDashboard" text,
  "photoRearSeats" text,
  "photoPassenger" text,
  "photoDriver" text,
  "createdAt" timestamptz not null default now()
);

create unique index if not exists "Car_registrationNumber_key" on "Car" ("registrationNumber");

create table if not exists "Review" (
  id text primary key,
  "carId" text not null references "Car" (id) on delete cascade,
  "qrId" text not null,
  rating integer not null,
  text text not null,
  reviewer text not null default 'Пассажир по QR',
  "createdAt" timestamptz not null default now()
);

create table if not exists "Inspection" (
  id text primary key,
  "carId" text not null references "Car" (id) on delete cascade,
  "stationAddress" text not null,
  "assignedClass" "CarClass" not null,
  "certificateId" text not null,
  "qrId" text not null,
  "inspectedAt" timestamptz not null default now()
);

create table if not exists "CarSourcePhoto" (
  id text primary key,
  "carId" text not null references "Car" (id) on delete cascade,
  url text not null
);

create table if not exists "CarMinimalPhoto" (
  id text primary key,
  "carId" text not null references "Car" (id) on delete cascade,
  url text not null,
  label text not null,
  sort integer not null default 0
);

create table if not exists "CarStudioPhoto" (
  id text primary key,
  "carId" text not null references "Car" (id) on delete cascade,
  url text not null,
  label text not null,
  sort integer not null default 0
);
