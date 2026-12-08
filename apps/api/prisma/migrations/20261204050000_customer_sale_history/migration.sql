ALTER TABLE "AppointmentTicket" ADD COLUMN "businessCustomerId" TEXT;
ALTER TABLE "AppointmentTicket" ADD CONSTRAINT "AppointmentTicket_businessId_businessCustomerId_fkey"
  FOREIGN KEY ("businessId", "businessCustomerId") REFERENCES "BusinessCustomer"("businessId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AppointmentTicket" ADD CONSTRAINT "AppointmentTicket_retail_customer_check"
  CHECK ("businessCustomerId" IS NULL OR "appointmentId" IS NULL);
CREATE INDEX "AppointmentTicket_businessId_businessCustomerId_createdAt_id_idx"
  ON "AppointmentTicket"("businessId", "businessCustomerId", "createdAt", "id");
