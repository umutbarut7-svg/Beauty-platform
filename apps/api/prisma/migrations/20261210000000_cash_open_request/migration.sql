ALTER TABLE "CashShift" ADD COLUMN "openingRequestId" TEXT;
CREATE UNIQUE INDEX "CashShift_businessId_openingRequestId_key" ON "CashShift"("businessId", "openingRequestId");
ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_openingRequestId_format" CHECK ("openingRequestId" IS NULL OR "openingRequestId" ~ '^[A-Za-z0-9_-]{1,128}$');
