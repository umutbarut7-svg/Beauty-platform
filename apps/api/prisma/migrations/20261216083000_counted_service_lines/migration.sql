-- Retain the existing multi-service rule. A single line needs a verified count.
ALTER TABLE "Appointment"
  DROP CONSTRAINT "Appointment_service_line_count",
  ADD CONSTRAINT "Appointment_service_line_count" CHECK (
    "bookedServiceLines" IS NULL OR (
      jsonb_typeof("bookedServiceLines") = 'array'
      AND jsonb_array_length("bookedServiceLines") = 1 + cardinality("additionalServiceIds")
      AND (
        cardinality("additionalServiceIds") BETWEEN 1 AND 3
        OR (
          cardinality("additionalServiceIds") = 0
          AND (("bookedServiceLines"->0->>'serviceId') = "serviceId") IS TRUE
          AND (jsonb_typeof("bookedServiceLines"->0->'quantity') = 'number') IS TRUE
          AND (("bookedServiceLines"->0->>'quantity') ~ '^([2-9]|[1-9][0-9]{1,2})$') IS TRUE
        )
      )
    )
  );
