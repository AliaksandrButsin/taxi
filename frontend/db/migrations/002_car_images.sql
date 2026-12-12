create table if not exists "CarImage" (
  id text primary key,
  "carId" text not null,
  kind text not null,
  label text not null default '',
  "contentType" text not null,
  bytes bytea not null,
  "createdAt" timestamptz not null default now()
);

create index if not exists "CarImage_carId_idx" on "CarImage" ("carId");
