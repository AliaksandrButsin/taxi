-- AlterEnum
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'PASSPORT';
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'COMPANY_PROOF';

-- CreateEnum
CREATE TYPE "FactSource" AS ENUM ('PASSPORT', 'ID_CARD', 'COMPANY_DOCUMENT', 'MANUAL', 'REGISTRATION');

-- CreateEnum
CREATE TYPE "FactStatus" AS ENUM ('DRAFT', 'PENDING', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN "verificationComment" TEXT;

-- CreateTable
CREATE TABLE "ProfileFact" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "source" "FactSource" NOT NULL,
    "status" "FactStatus" NOT NULL DEFAULT 'DRAFT',
    "comment" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileFact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProfileFact_profileId_field_key" ON "ProfileFact"("profileId", "field");

-- CreateIndex
CREATE INDEX "ProfileFact_profileId_idx" ON "ProfileFact"("profileId");

-- AddForeignKey
ALTER TABLE "ProfileFact" ADD CONSTRAINT "ProfileFact_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
