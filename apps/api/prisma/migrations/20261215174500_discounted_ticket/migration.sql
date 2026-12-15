ALTER TABLE "AppointmentTicket"
 ADD COLUMN "discountPercent" INTEGER,
 ADD COLUMN "discountMinor" BIGINT,
 ADD CONSTRAINT "AppointmentTicket_discount_check" CHECK (
   ("discountPercent" IS NULL AND "discountMinor" IS NULL) OR
   (currency='TRY' AND "discountPercent" IS NOT NULL AND "discountPercent" BETWEEN 1 AND 99
    AND "discountMinor" IS NOT NULL AND "discountMinor" > 0)
 );
