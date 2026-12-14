ALTER TABLE "Conversation" ADD COLUMN "appointmentId" TEXT;
CREATE UNIQUE INDEX "Conversation_businessId_appointmentId_key" ON "Conversation"("businessId", "appointmentId");
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_businessId_appointmentId_fkey" FOREIGN KEY ("businessId", "appointmentId") REFERENCES "Appointment"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
