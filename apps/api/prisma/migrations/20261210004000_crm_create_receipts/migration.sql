CREATE TABLE "CrmCreateReceipt" (
 "businessId" TEXT NOT NULL,
 "key" TEXT NOT NULL,
 "actorId" TEXT NOT NULL,
 "operation" TEXT NOT NULL,
 "requestHash" TEXT NOT NULL,
 "resultId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "CrmCreateReceipt_pkey" PRIMARY KEY ("businessId", "key"),
 CONSTRAINT "CrmCreateReceipt_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
