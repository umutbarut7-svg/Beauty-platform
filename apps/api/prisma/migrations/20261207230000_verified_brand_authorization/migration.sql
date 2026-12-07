CREATE TYPE "BrandAuthorizationStatus" AS ENUM ('DECLARED', 'VERIFIED', 'REVOKED');
CREATE TABLE "VerifiedBrandIdentity" (
  "id" TEXT PRIMARY KEY,
  "canonicalName" TEXT NOT NULL CHECK (length(trim("canonicalName")) > 0),
  "registryKey" TEXT NOT NULL UNIQUE CHECK (length(trim("registryKey")) > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "VerifiedBrandAuthorization" (
  "id" TEXT PRIMARY KEY,
  "brandId" TEXT NOT NULL REFERENCES "VerifiedBrandIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierBusinessId" TEXT NOT NULL REFERENCES "SupplierProfile"("businessId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "marketId" TEXT NOT NULL REFERENCES "Market"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "categoryId" TEXT NOT NULL REFERENCES "PlatformCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "BrandAuthorizationStatus" NOT NULL DEFAULT 'DECLARED',
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validUntil" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "verifiedBy" TEXT,
  "evidenceReference" TEXT,
  UNIQUE ("brandId", "supplierBusinessId", "marketId", "categoryId"),
  CHECK ("validFrom" < "validUntil"),
  CHECK ("status" <> 'VERIFIED' OR ("revokedAt" IS NULL AND "verifiedBy" IS NOT NULL AND length(trim("verifiedBy")) > 0 AND "evidenceReference" IS NOT NULL AND length(trim("evidenceReference")) > 0)),
  CHECK ("status" <> 'REVOKED' OR "revokedAt" IS NOT NULL)
);
