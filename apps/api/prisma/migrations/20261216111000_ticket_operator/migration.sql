CREATE TABLE "TicketOperator" (
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketOperator_pkey" PRIMARY KEY ("businessId", "userId")
);

CREATE INDEX "TicketOperator_userId_idx" ON "TicketOperator"("userId");

ALTER TABLE "TicketOperator" ADD CONSTRAINT "TicketOperator_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TicketOperator" ADD CONSTRAINT "TicketOperator_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
