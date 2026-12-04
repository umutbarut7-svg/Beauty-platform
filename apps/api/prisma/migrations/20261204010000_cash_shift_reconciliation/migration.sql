ALTER TABLE "CashShift"
  ADD COLUMN "expectedClosingMinor" BIGINT,
  ADD COLUMN "closingVarianceMinor" BIGINT,
  ADD CONSTRAINT "CashShift_reconciliation_check" CHECK (
    ("expectedClosingMinor" IS NULL AND "closingVarianceMinor" IS NULL)
    OR ("expectedClosingMinor" IS NOT NULL AND "closingVarianceMinor" IS NOT NULL
        AND "closedAt" IS NOT NULL AND "countedClosingMinor" IS NOT NULL
        AND "closingVarianceMinor"::numeric = "countedClosingMinor"::numeric - "expectedClosingMinor"::numeric)
  );

ALTER TABLE "FinancialLedgerEntry" DROP CONSTRAINT "FinancialLedgerEntry_tender_scope_check";
ALTER TABLE "FinancialLedgerEntry" ADD CONSTRAINT "FinancialLedgerEntry_tender_scope_check" CHECK (
  ("tenderMethod" IS NULL AND "cashShiftId" IS NULL)
  OR ("tenderMethod" IS NOT NULL
      AND ((type = 'CHARGE' AND "sourceType" = 'APPOINTMENT')
        OR (type = 'REFUND' AND "sourceType" = 'REFUND' AND "reversalOfId" IS NOT NULL))
      AND (("tenderMethod" = 'CASH' AND "cashShiftId" IS NOT NULL)
        OR ("tenderMethod" <> 'CASH' AND "cashShiftId" IS NULL)))
);
