-- Accountless bookings still require an existing tenant-scoped CRM profile.
ALTER TABLE "Appointment" ALTER COLUMN "customerId" DROP NOT NULL;
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_customer_identity_check"
 CHECK ("customerId" IS NOT NULL OR "businessCustomerId" IS NOT NULL);
