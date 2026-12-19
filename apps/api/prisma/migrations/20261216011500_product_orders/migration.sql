CREATE TABLE "ProductOrder" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "products" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "ticketId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductOrder_businessId_ticketId_fkey" FOREIGN KEY ("businessId","ticketId") REFERENCES "AppointmentTicket"("businessId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (jsonb_typeof("products") = 'array' AND jsonb_array_length("products") BETWEEN 1 AND 20),
  CHECK (("status" IN ('PENDING','CANCELLED') AND "ticketId" IS NULL) OR ("status" = 'DELIVERED' AND "ticketId" IS NOT NULL))
);
CREATE UNIQUE INDEX "ProductOrder_userId_requestId_key" ON "ProductOrder"("userId","requestId");
CREATE UNIQUE INDEX "ProductOrder_businessId_ticketId_key" ON "ProductOrder"("businessId","ticketId");
CREATE INDEX "ProductOrder_businessId_createdAt_id_idx" ON "ProductOrder"("businessId","createdAt","id");
CREATE INDEX "ProductOrder_userId_createdAt_id_idx" ON "ProductOrder"("userId","createdAt","id");
