-- AlterTable
ALTER TABLE "User" ADD COLUMN "birthDate" TEXT;
ALTER TABLE "User" ADD COLUMN "sex" TEXT;

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN "isAnonymous" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Profile" ADD COLUMN "hasPesel" BOOLEAN NOT NULL DEFAULT false;
