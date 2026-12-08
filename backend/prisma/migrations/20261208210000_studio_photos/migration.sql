CREATE TABLE "CarStudioPhoto" (
  "id" TEXT NOT NULL,
  "carId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "sort" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CarStudioPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarStudioPhoto_carId_sort_idx" ON "CarStudioPhoto"("carId", "sort");

ALTER TABLE "CarStudioPhoto"
  ADD CONSTRAINT "CarStudioPhoto_carId_fkey"
  FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
