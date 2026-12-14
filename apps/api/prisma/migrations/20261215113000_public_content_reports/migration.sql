ALTER TABLE "Business" ADD COLUMN "discoveryRatingsHidden" BOOLEAN NOT NULL DEFAULT false;
CREATE TYPE "PublicContentTarget" AS ENUM ('PORTFOLIO', 'RATINGS');
CREATE TYPE "PublicContentDecision" AS ENUM ('KEEP', 'HIDE');

CREATE TABLE "PublicContentReport" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "target" "PublicContentTarget" NOT NULL,
    "openKey" TEXT,
    "decision" "PublicContentDecision",
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PublicContentReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PublicContentReport_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PublicContentReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PublicContentReport_openKey_key" ON "PublicContentReport"("openKey");
CREATE INDEX "PublicContentReport_businessId_reviewedAt_createdAt_idx" ON "PublicContentReport"("businessId", "reviewedAt", "createdAt");
