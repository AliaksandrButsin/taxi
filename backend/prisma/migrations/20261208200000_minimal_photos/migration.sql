CREATE TABLE "CarMinimalPhoto" (
  "id" TEXT NOT NULL,
  "carId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "sort" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CarMinimalPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarMinimalPhoto_carId_sort_idx" ON "CarMinimalPhoto"("carId", "sort");

ALTER TABLE "CarMinimalPhoto"
  ADD CONSTRAINT "CarMinimalPhoto_carId_fkey"
  FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
