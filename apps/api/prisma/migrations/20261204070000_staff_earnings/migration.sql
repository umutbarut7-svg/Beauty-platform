CREATE TABLE "StaffEarning" (
  id TEXT PRIMARY KEY, "businessId" TEXT NOT NULL, "staffId" TEXT NOT NULL,
  "appointmentId" TEXT, "requestId" TEXT, "rateId" TEXT,
  "basisPoints" INTEGER, "serviceMinor" BIGINT,
  currency CHAR(3) NOT NULL, "amountMinor" BIGINT NOT NULL CHECK ("amountMinor" > 0),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  "actorId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("businessId", id), UNIQUE ("businessId", "appointmentId"), UNIQUE ("businessId", "requestId"),
  FOREIGN KEY ("businessId", "staffId") REFERENCES "Staff"("businessId", id) ON DELETE RESTRICT,
  FOREIGN KEY ("businessId", "appointmentId") REFERENCES "Appointment"("businessId", id) ON DELETE RESTRICT,
  CHECK (("appointmentId" IS NULL AND "requestId" IS NOT NULL AND "rateId" IS NULL AND
    "basisPoints" IS NULL AND "serviceMinor" IS NULL) OR
    ("appointmentId" IS NOT NULL AND "requestId" IS NULL AND "rateId" IS NOT NULL AND
    "basisPoints" IS NOT NULL AND "basisPoints" BETWEEN 1 AND 10000 AND
    "serviceMinor" IS NOT NULL AND "serviceMinor" >= "amountMinor"))
);
CREATE UNIQUE INDEX "StaffCommissionRate_businessId_staffId_id_key" ON "StaffCommissionRate"("businessId","staffId",id);
ALTER TABLE "StaffEarning" ADD FOREIGN KEY ("businessId","staffId","rateId")
  REFERENCES "StaffCommissionRate"("businessId","staffId",id) ON DELETE RESTRICT;
CREATE INDEX "StaffEarning_history_idx" ON "StaffEarning"("businessId","staffId","createdAt" DESC,id DESC);
CREATE UNIQUE INDEX "CashDrawerMovement_businessId_id_key" ON "CashDrawerMovement"("businessId",id);
CREATE TABLE "StaffEarningPayment" (
  "businessId" TEXT NOT NULL, "earningId" TEXT NOT NULL, method TEXT NOT NULL,
  reference TEXT NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 128),
  "actorId" TEXT NOT NULL, "drawerId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("businessId","earningId"),
  UNIQUE ("businessId", method, reference), UNIQUE ("businessId","drawerId"),
  FOREIGN KEY ("businessId","earningId") REFERENCES "StaffEarning"("businessId",id) ON DELETE RESTRICT,
  FOREIGN KEY ("businessId","drawerId") REFERENCES "CashDrawerMovement"("businessId",id) ON DELETE RESTRICT,
  CHECK ((method = 'CASH' AND "drawerId" IS NOT NULL) OR (method = 'BANK_TRANSFER' AND "drawerId" IS NULL))
);
CREATE TRIGGER "StaffEarning_immutable" BEFORE UPDATE OR DELETE ON "StaffEarning"
  FOR EACH ROW EXECUTE FUNCTION "orzell_reject_financial_mutation"();
CREATE TRIGGER "StaffEarningPayment_immutable" BEFORE UPDATE OR DELETE ON "StaffEarningPayment"
  FOR EACH ROW EXECUTE FUNCTION "orzell_reject_financial_mutation"();
