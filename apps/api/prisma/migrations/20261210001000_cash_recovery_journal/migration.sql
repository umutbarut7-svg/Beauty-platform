CREATE TABLE "CashRecoveryOperation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "command" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PREPARED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CashRecoveryOperation_status_check" CHECK ("status" IN ('PREPARED','DISPATCHED','COMPLETED','CANCELLED')),
  CONSTRAINT "CashRecoveryOperation_request_check" CHECK ("requestId" ~ '^[A-Za-z0-9_-]{1,128}$')
);
CREATE UNIQUE INDEX "CashRecoveryOperation_businessId_actorId_requestId_key" ON "CashRecoveryOperation"("businessId","actorId","requestId");
CREATE INDEX "CashRecoveryOperation_businessId_actorId_status_idx" ON "CashRecoveryOperation"("businessId","actorId","status");
CREATE UNIQUE INDEX "CashRecoveryOperation_one_pending" ON "CashRecoveryOperation"("businessId","actorId") WHERE "status" IN ('PREPARED','DISPATCHED');
