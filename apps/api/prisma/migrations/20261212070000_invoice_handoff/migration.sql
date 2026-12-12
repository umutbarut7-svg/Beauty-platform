CREATE TABLE "InvoiceHandoff" (
  "businessId" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "currency" CHAR(3) NOT NULL CHECK ("currency" = 'TRY'),
  "totalMinor" BIGINT NOT NULL CHECK ("totalMinor" > 0),
  "lines" JSONB NOT NULL CHECK (jsonb_typeof("lines") = 'array'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("businessId", "ticketId"),
  FOREIGN KEY ("businessId", "ticketId") REFERENCES "AppointmentTicket" ("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "InvoiceHandoffIssuance" (
  "businessId" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "reference" VARCHAR(64) NOT NULL CHECK ("reference" ~ '^[A-Z0-9][A-Z0-9-]{7,63}$'),
  "issuedDay" CHAR(10) NOT NULL,
  "amountMinor" BIGINT NOT NULL CHECK ("amountMinor" > 0),
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("businessId", "ticketId"),
  FOREIGN KEY ("businessId", "ticketId") REFERENCES "InvoiceHandoff" ("businessId", "ticketId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvoiceHandoffIssuance_businessId_reference_key" ON "InvoiceHandoffIssuance" ("businessId", "reference");

CREATE FUNCTION orzell_invoice_handoff_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Invoice handoff evidence is append-only';
END;
$$;
CREATE TRIGGER "InvoiceHandoff_immutable" BEFORE UPDATE OR DELETE ON "InvoiceHandoff"
FOR EACH ROW EXECUTE FUNCTION orzell_invoice_handoff_immutable();
CREATE TRIGGER "InvoiceHandoffIssuance_immutable" BEFORE UPDATE OR DELETE ON "InvoiceHandoffIssuance"
FOR EACH ROW EXECUTE FUNCTION orzell_invoice_handoff_immutable();
