ALTER TABLE "AppointmentTicket"
  ALTER COLUMN "appointmentId" DROP NOT NULL,
  ADD COLUMN "retailRequestId" TEXT,
  ADD CONSTRAINT "AppointmentTicket_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "AppointmentTicket_origin_check"
    CHECK (("appointmentId" IS NULL) <> ("retailRequestId" IS NULL));
CREATE UNIQUE INDEX "AppointmentTicket_businessId_retailRequestId_key"
  ON "AppointmentTicket"("businessId", "retailRequestId");
CREATE INDEX "AppointmentTicket_businessId_createdAt_id_idx"
  ON "AppointmentTicket"("businessId", "createdAt", "id");

ALTER TABLE "FinancialLedgerEntry" DROP CONSTRAINT "FinancialLedgerEntry_tender_scope_check";
ALTER TABLE "FinancialLedgerEntry" ADD CONSTRAINT "FinancialLedgerEntry_tender_scope_check" CHECK (
  ("tenderMethod" IS NULL AND "cashShiftId" IS NULL)
  OR ("tenderMethod" IS NOT NULL
      AND ((type = 'CHARGE' AND "sourceType" IN ('APPOINTMENT', 'RETAIL_TICKET'))
        OR (type = 'REFUND' AND "sourceType" = 'REFUND' AND "reversalOfId" IS NOT NULL))
      AND (("tenderMethod" = 'CASH' AND "cashShiftId" IS NOT NULL)
        OR ("tenderMethod" <> 'CASH' AND "cashShiftId" IS NULL)))
);
