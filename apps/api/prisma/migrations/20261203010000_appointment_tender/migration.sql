CREATE TYPE "LedgerTenderMethod" AS ENUM ('CASH', 'POS', 'BANK_TRANSFER');
ALTER TABLE "FinancialLedgerEntry"
  ADD COLUMN "tenderMethod" "LedgerTenderMethod",
  ADD COLUMN "cashShiftId" TEXT,
  ADD CONSTRAINT "FinancialLedgerEntry_cashShiftId_fkey"
    FOREIGN KEY ("cashShiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialLedgerEntry_tender_scope_check" CHECK (
    ("tenderMethod" IS NULL AND "cashShiftId" IS NULL)
    OR ("tenderMethod" IS NOT NULL AND type = 'CHARGE' AND "sourceType" = 'APPOINTMENT'
      AND (("tenderMethod" = 'CASH' AND "cashShiftId" IS NOT NULL)
        OR ("tenderMethod" <> 'CASH' AND "cashShiftId" IS NULL)))
  );
CREATE INDEX "FinancialLedgerEntry_cashShiftId_idx" ON "FinancialLedgerEntry"("cashShiftId");
