ALTER TABLE "Car" ADD COLUMN "photoPassenger" TEXT;
ALTER TABLE "Car" ADD COLUMN "photoDriver" TEXT;

CREATE TABLE "CarSourcePhoto" (
  "id" TEXT NOT NULL,
  "carId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CarSourcePhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarSourcePhoto_carId_idx" ON "CarSourcePhoto"("carId");

ALTER TABLE "CarSourcePhoto"
  ADD CONSTRAINT "CarSourcePhoto_carId_fkey"
  FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
