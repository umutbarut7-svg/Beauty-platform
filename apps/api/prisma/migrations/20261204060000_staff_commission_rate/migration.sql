CREATE TABLE "StaffCommissionRate" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "basisPoints" INTEGER NOT NULL CHECK ("basisPoints" BETWEEN 0 AND 10000),
  "reason" TEXT NOT NULL CHECK (length(btrim("reason")) BETWEEN 1 AND 500),
  "actorId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffCommissionRate_businessId_staffId_fkey" FOREIGN KEY ("businessId", "staffId")
    REFERENCES "Staff"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StaffCommissionRate_businessId_requestId_key"
  ON "StaffCommissionRate"("businessId", "requestId");
CREATE INDEX "StaffCommissionRate_businessId_staffId_effectiveAt_id_idx"
  ON "StaffCommissionRate"("businessId", "staffId", "effectiveAt", "id");
CREATE TRIGGER "StaffCommissionRate_immutable" BEFORE UPDATE OR DELETE ON "StaffCommissionRate"
  FOR EACH ROW EXECUTE FUNCTION "orzell_reject_financial_mutation"();

CREATE INDEX "Appointment_staff_completed_value_date_idx"
  ON "Appointment"("businessId", (COALESCE("completedAt", "startsAt")))
  WHERE status = 'COMPLETED' AND "staffId" IS NOT NULL;
