CREATE TABLE "CashShift" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "openBusinessId" TEXT,
    "currency" CHAR(3) NOT NULL,
    "openingMinor" BIGINT NOT NULL,
    "countedClosingMinor" BIGINT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "openedById" TEXT NOT NULL,
    "closedById" TEXT,
    CONSTRAINT "CashShift_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CashShift_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashShift_amounts_check" CHECK ("openingMinor" >= 0 AND ("countedClosingMinor" IS NULL OR "countedClosingMinor" >= 0)),
    CONSTRAINT "CashShift_state_check" CHECK (
        ("openBusinessId" IS NOT NULL AND "openBusinessId" = "businessId" AND "closedAt" IS NULL AND "closedById" IS NULL AND "countedClosingMinor" IS NULL)
        OR ("openBusinessId" IS NULL AND "closedAt" IS NOT NULL AND "closedById" IS NOT NULL AND "countedClosingMinor" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "CashShift_openBusinessId_key" ON "CashShift"("openBusinessId");
CREATE INDEX "CashShift_businessId_openedAt_idx" ON "CashShift"("businessId", "openedAt");
