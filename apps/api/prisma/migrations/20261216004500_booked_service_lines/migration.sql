-- Older bookings keep their original aggregate amount. Never infer historical rates.
ALTER TABLE "Appointment"
  ADD COLUMN "bookedServiceLines" JSONB,
  ADD CONSTRAINT "Appointment_service_line_count" CHECK (
    "bookedServiceLines" IS NULL OR (
      jsonb_typeof("bookedServiceLines") = 'array'
      AND cardinality("additionalServiceIds") BETWEEN 1 AND 3
      AND jsonb_array_length("bookedServiceLines") = 1 + cardinality("additionalServiceIds")
    )
  );
