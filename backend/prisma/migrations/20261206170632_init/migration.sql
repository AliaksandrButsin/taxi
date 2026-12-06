-- CreateEnum
CREATE TYPE "UserKind" AS ENUM ('individual', 'legal_entity');

-- CreateEnum
CREATE TYPE "CarClass" AS ENUM ('эконом', 'регуляр', 'первый');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "kind" "UserKind" NOT NULL,
    "fullName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "roles" TEXT[],
    "companyName" TEXT,
    "services" TEXT[],
    "stationAddress" TEXT,
    "connectionPaid" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Car" (
    "id" TEXT NOT NULL,
    "ownerId" UUID NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "vin" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "registrationCertificatePhoto" TEXT NOT NULL,
    "ownerPassportPhoto" TEXT NOT NULL,
    "confirmedByUser" BOOLEAN NOT NULL DEFAULT false,
    "rodoAccepted" BOOLEAN NOT NULL DEFAULT false,
    "rodoAcceptedAt" TIMESTAMP(3),
    "photoStyle" TEXT NOT NULL DEFAULT 'unified',
    "photoBackground" TEXT NOT NULL DEFAULT 'unified',
    "photoFront" TEXT,
    "photoSide" TEXT,
    "photoRear" TEXT,
    "photoInterior" TEXT,
    "carClass" "CarClass",
    "certificateId" TEXT,
    "qrId" TEXT,
    "contactsHiddenUntilRequest" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Car_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inspection" (
    "id" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "stationAddress" TEXT NOT NULL,
    "serviceUserId" UUID,
    "assignedClass" "CarClass" NOT NULL,
    "certificateId" TEXT NOT NULL,
    "qrId" TEXT NOT NULL,
    "inspectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "qrId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "reviewer" TEXT NOT NULL DEFAULT 'Пассажир по QR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Car_certificateId_key" ON "Car"("certificateId");

-- CreateIndex
CREATE UNIQUE INDEX "Car_qrId_key" ON "Car"("qrId");

-- CreateIndex
CREATE UNIQUE INDEX "Inspection_certificateId_key" ON "Inspection"("certificateId");

-- CreateIndex
CREATE UNIQUE INDEX "Inspection_qrId_key" ON "Inspection"("qrId");

-- AddForeignKey
ALTER TABLE "Car" ADD CONSTRAINT "Car_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Inspection" ADD CONSTRAINT "Inspection_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Inspection" ADD CONSTRAINT "Inspection_serviceUserId_fkey" FOREIGN KEY ("serviceUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
