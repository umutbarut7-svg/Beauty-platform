CREATE TABLE "B2BQuoteMutationReceipt" (
  "quoteId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" >= 0),
  "businessId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "B2BQuoteMutationReceipt_pkey" PRIMARY KEY ("quoteId", "revision"),
  CONSTRAINT "B2BQuoteMutationReceipt_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "B2BQuoteRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "B2BQuoteMutationReceipt_businessId_createdAt_idx" ON "B2BQuoteMutationReceipt"("businessId", "createdAt");
