-- Appointment tickets can retain the actual CRM identity at issuance.
-- Keep the original migration immutable. Existing tenant foreign keys and
-- the appointment/retail exclusive-origin check remain in force.
-- Legacy NULL links are retained; no historical tickets are rewritten.
BEGIN;

ALTER TABLE "AppointmentTicket"
  DROP CONSTRAINT "AppointmentTicket_retail_customer_check";

CREATE FUNCTION enforce_appointment_ticket_customer_snapshot()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."appointmentId" IS NOT NULL AND NEW."businessCustomerId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "Appointment" a
      WHERE a."businessId" = NEW."businessId"
        AND a."id" = NEW."appointmentId"
        AND a."businessCustomerId" = NEW."businessCustomerId"
      FOR SHARE
    ) THEN
      RAISE EXCEPTION 'AppointmentTicket_appointment_customer_check: CRM identity does not match appointment'
        USING ERRCODE = '23514', CONSTRAINT = 'AppointmentTicket_appointment_customer_check';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Validate the identity when written, not retroactively if the source CRM
-- profile is later merged. The ticket remains a historical snapshot.
CREATE TRIGGER "AppointmentTicket_customer_snapshot_guard"
BEFORE INSERT OR UPDATE OF "businessId", "appointmentId", "businessCustomerId"
ON "AppointmentTicket"
FOR EACH ROW EXECUTE FUNCTION enforce_appointment_ticket_customer_snapshot();

COMMIT;
