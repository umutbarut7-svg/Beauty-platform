ALTER TABLE "AppointmentTicket" ADD CONSTRAINT "AppointmentTicket_businessId_id_key" UNIQUE ("businessId", "id");

CREATE TABLE "TicketLineReturn" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "restocked" BOOLEAN NOT NULL,
  "requestId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketLineReturn_ticketId_position_fkey" FOREIGN KEY ("ticketId", "position")
    REFERENCES "AppointmentTicketLine"("ticketId", "position") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TicketLineReturn_businessId_ticketId_fkey" FOREIGN KEY ("businessId", "ticketId")
    REFERENCES "AppointmentTicket"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TicketLineReturn_businessId_id_key" ON "TicketLineReturn"("businessId", "id");
CREATE UNIQUE INDEX "TicketLineReturn_businessId_requestId_key" ON "TicketLineReturn"("businessId", "requestId");
CREATE INDEX "TicketLineReturn_businessId_ticketId_position_idx" ON "TicketLineReturn"("businessId", "ticketId", "position");

ALTER TABLE "RefundRecord" ADD COLUMN "ticketReturnId" TEXT;
ALTER TABLE "RefundRecord" ADD CONSTRAINT "RefundRecord_businessId_ticketReturnId_fkey"
  FOREIGN KEY ("businessId", "ticketReturnId") REFERENCES "TicketLineReturn"("businessId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "RefundRecord_businessId_ticketReturnId_idx" ON "RefundRecord"("businessId", "ticketReturnId");
