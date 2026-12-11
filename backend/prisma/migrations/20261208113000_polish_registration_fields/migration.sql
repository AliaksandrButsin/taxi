-- AlterTable
ALTER TABLE "Car" ADD COLUMN "registrationNumber" TEXT;
ALTER TABLE "Car" ADD COLUMN "vehicleType" TEXT;
ALTER TABLE "Car" ADD COLUMN "pesel" TEXT;
ALTER TABLE "Car" ADD COLUMN "ownerPostalCode" TEXT;
ALTER TABLE "Car" ADD COLUMN "ownerCity" TEXT;
ALTER TABLE "Car" ADD COLUMN "ownerStreet" TEXT;
ALTER TABLE "Car" ADD COLUMN "ownerBuilding" TEXT;
ALTER TABLE "Car" ADD COLUMN "secondOwnerName" TEXT;
ALTER TABLE "Car" ADD COLUMN "secondOwnerPesel" TEXT;
ALTER TABLE "Car" ADD COLUMN "secondOwnerPostalCode" TEXT;
ALTER TABLE "Car" ADD COLUMN "secondOwnerCity" TEXT;
ALTER TABLE "Car" ADD COLUMN "secondOwnerStreet" TEXT;
ALTER TABLE "Car" ADD COLUMN "secondOwnerBuilding" TEXT;
ALTER TABLE "Car" ADD COLUMN "twoOwners" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Car" ADD COLUMN "vehicleUse" TEXT;
ALTER TABLE "Car" ADD COLUMN "registrationCertificateBackPhoto" TEXT;
