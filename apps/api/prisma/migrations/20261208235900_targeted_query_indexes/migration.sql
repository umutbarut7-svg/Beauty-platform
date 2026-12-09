-- Additive only. Measure query plans and deployment lock duration in isolated
-- staging before production. No data modifications or existing index drops.
CREATE INDEX "Appointment_businessId_createdAt_idx"
ON "Appointment" ("businessId", "createdAt");

CREATE INDEX "Appointment_businessId_status_completedAt_idx"
ON "Appointment" ("businessId", "status", "completedAt");

CREATE INDEX "AttributionTouch_businessId_occurredAt_idx"
ON "AttributionTouch" ("businessId", "occurredAt");

CREATE INDEX "BackgroundJob_status_lockedAt_idx"
ON "BackgroundJob" ("status", "lockedAt");
