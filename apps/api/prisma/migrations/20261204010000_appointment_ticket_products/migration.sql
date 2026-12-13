ALTER TABLE "AppointmentTicketLine"
  DROP CONSTRAINT "AppointmentTicketLine_kind_check",
  ADD CONSTRAINT "AppointmentTicketLine_kind_check" CHECK (
    "kind" = 'SERVICE' OR ("kind" = 'PRODUCT' AND "unitAmountMinor" > 0)
  );
