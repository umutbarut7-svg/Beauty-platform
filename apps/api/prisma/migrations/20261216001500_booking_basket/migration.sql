ALTER TABLE "Appointment"
  ADD COLUMN "additionalServiceIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "bookingLabel" TEXT,
  ADD COLUMN "requestedProducts" JSONB,
  ADD CONSTRAINT "Appointment_extra_services" CHECK (
    cardinality("additionalServiceIds") <= 3
    AND NOT ("serviceId" = ANY("additionalServiceIds"))
    AND (cardinality("additionalServiceIds") = 0 OR "bookingLabel" IS NOT NULL)
  );
