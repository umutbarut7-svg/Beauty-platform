CREATE TABLE "FullSalonCustomerSource" (
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "sourceTotal" INTEGER NOT NULL,
    "sourceDigest" TEXT NOT NULL,
    "rowDigest" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "originalPhone" TEXT NOT NULL,
    "originalEmail" TEXT NOT NULL,
    "fileNo" TEXT NOT NULL,
    "phoneDigits" TEXT NOT NULL,
    "contactReview" BOOLEAN NOT NULL,
    CONSTRAINT "FullSalonCustomerSource_pkey" PRIMARY KEY ("businessId", "rowNumber"),
    CONSTRAINT "FullSalonCustomerSource_bounds_check" CHECK ("rowNumber" >= 1 AND "rowNumber" <= "sourceTotal" AND "sourceTotal" <= 1000),
    CONSTRAINT "FullSalonCustomerSource_digest_check" CHECK ("sourceDigest" ~ '^[a-f0-9]{64}$' AND "rowDigest" ~ '^[a-f0-9]{64}$')
);
CREATE UNIQUE INDEX "FullSalonCustomerSource_businessId_customerId_key" ON "FullSalonCustomerSource"("businessId", "customerId");
CREATE INDEX "FullSalonCustomerSource_businessId_phoneDigits_idx" ON "FullSalonCustomerSource"("businessId", "phoneDigits");
ALTER TABLE "FullSalonCustomerSource" ADD CONSTRAINT "FullSalonCustomerSource_businessId_customerId_fkey" FOREIGN KEY ("businessId", "customerId") REFERENCES "BusinessCustomer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
