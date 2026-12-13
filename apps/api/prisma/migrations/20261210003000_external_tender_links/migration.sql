CREATE UNIQUE INDEX "FinancialLedgerEntry_businessId_id_key" ON "FinancialLedgerEntry"("businessId","id");
CREATE TABLE "ExternalTenderLink" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "businessId" TEXT NOT NULL,
 "ledgerEntryId" TEXT NOT NULL,
 "actorId" TEXT NOT NULL,
 "requestId" TEXT NOT NULL,
 "referenceHash" TEXT NOT NULL,
 "method" "LedgerTenderMethod" NOT NULL,
 "currency" CHAR(3) NOT NULL,
 "type" "FinancialLedgerEntryType" NOT NULL,
 "amountMinor" BIGINT NOT NULL,
 "day" CHAR(10) NOT NULL,
 "timezone" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'ACTIVE',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "revokedAt" TIMESTAMP(3),
 "revokedById" TEXT,
 CONSTRAINT "ExternalTenderLink_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ExternalTenderLink_businessId_ledgerEntryId_fkey" FOREIGN KEY ("businessId","ledgerEntryId") REFERENCES "FinancialLedgerEntry"("businessId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ExternalTenderLink_values_check" CHECK ("method" IN ('POS','BANK_TRANSFER') AND "type" IN ('CHARGE','REFUND') AND "amountMinor">0 AND "currency"='TRY' AND "referenceHash" ~ '^[a-f0-9]{64}$'),
 CONSTRAINT "ExternalTenderLink_status_check" CHECK (("status"='ACTIVE' AND "revokedAt" IS NULL AND "revokedById" IS NULL) OR ("status"='REVOKED' AND "revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL))
);
CREATE UNIQUE INDEX "ExternalTenderLink_businessId_requestId_key" ON "ExternalTenderLink"("businessId","requestId");
CREATE INDEX "ExternalTenderLink_businessId_day_method_currency_status_idx" ON "ExternalTenderLink"("businessId","day","method","currency","status");
CREATE UNIQUE INDEX "ExternalTenderLink_active_ledger_key" ON "ExternalTenderLink"("businessId","ledgerEntryId") WHERE "status"='ACTIVE';
CREATE UNIQUE INDEX "ExternalTenderLink_active_reference_key" ON "ExternalTenderLink"("businessId","referenceHash") WHERE "status"='ACTIVE';
