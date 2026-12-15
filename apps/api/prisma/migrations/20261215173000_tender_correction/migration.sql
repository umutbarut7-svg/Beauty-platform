CREATE TABLE "TenderCorrection" (
  "businessId" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "requestId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "reason" TEXT NOT NULL CHECK (length(btrim("reason")) BETWEEN 3 AND 300),
  "priorMethod" "LedgerTenderMethod" NOT NULL,
  "method" "LedgerTenderMethod" NOT NULL,
  "shiftId" TEXT,
  "currency" CHAR(3) NOT NULL CHECK ("currency" = 'TRY'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("businessId","entryId","revision"),
  UNIQUE ("businessId","requestId"),
  FOREIGN KEY ("businessId","entryId") REFERENCES "FinancialLedgerEntry"("businessId","id") ON DELETE RESTRICT,
  FOREIGN KEY ("businessId","shiftId","currency") REFERENCES "CashShift"("businessId","id","currency") ON DELETE RESTRICT,
  CHECK ("method" <> "priorMethod"),
  CHECK (("method" = 'CASH' OR "priorMethod" = 'CASH') = ("shiftId" IS NOT NULL))
);

CREATE FUNCTION orzell_guard_correction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  original "FinancialLedgerEntry"%ROWTYPE;
  prior "TenderCorrection"%ROWTYPE;
  active_shift "CashShift"%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Tender history is append only';
  END IF;
  SELECT * INTO STRICT original FROM "FinancialLedgerEntry"
    WHERE "businessId" = NEW."businessId" AND id = NEW."entryId" AND type = 'CHARGE'
      AND currency = NEW.currency AND "tenderMethod" IS NOT NULL
      AND (("sourceType" = 'APPOINTMENT' AND reason = 'MANUAL_APPOINTMENT_COLLECTION')
        OR ("sourceType" = 'RETAIL_TICKET' AND reason = 'MANUAL_RETAIL_COLLECTION')) FOR UPDATE;
  SELECT * INTO prior FROM "TenderCorrection" WHERE "businessId" = NEW."businessId" AND "entryId" = NEW."entryId"
    ORDER BY revision DESC LIMIT 1;
  IF NEW.revision <> coalesce(prior.revision,0)+1 OR NEW."priorMethod" <> coalesce(prior.method,original."tenderMethod")
     OR EXISTS (SELECT 1 FROM "RefundRecord" WHERE "businessId"=NEW."businessId" AND "originalEntryId"=NEW."entryId")
     OR EXISTS (SELECT 1 FROM "ExternalTenderLink" WHERE "businessId"=NEW."businessId" AND "ledgerEntryId"=NEW."entryId" AND status='ACTIVE') THEN
    RAISE EXCEPTION 'Inconsistent tender correction';
  END IF;
  IF NEW."shiftId" IS NOT NULL THEN
    SELECT * INTO STRICT active_shift FROM "CashShift" WHERE id=NEW."shiftId" AND "businessId"=NEW."businessId"
      AND "openBusinessId"=NEW."businessId" AND "closedAt" IS NULL AND "openedAt" <= original."createdAt" FOR UPDATE;
    IF NEW."priorMethod"='CASH' AND NEW."shiftId" IS DISTINCT FROM coalesce(prior."shiftId",original."cashShiftId") THEN
      RAISE EXCEPTION 'Cash shift mismatch';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tender_correction_guard BEFORE INSERT OR UPDATE OR DELETE ON "TenderCorrection"
  FOR EACH ROW EXECUTE FUNCTION orzell_guard_correction();
CREATE TRIGGER tender_correction_truncate BEFORE TRUNCATE ON "TenderCorrection"
  FOR EACH STATEMENT EXECUTE FUNCTION orzell_guard_correction();

CREATE VIEW "EffectiveLedgerEntry" AS
SELECT l.id,l."businessId",l.type,l."amountMinor",l.currency,l."revenueStream",l."sourceType",l."sourceId",
       l."idempotencyKey",l.reason,l."actorId",l."correlationId",l."reversalOfId",l."createdAt",
       coalesce(c.method,l."tenderMethod") AS "tenderMethod",
       CASE WHEN c.revision IS NULL THEN l."cashShiftId" WHEN c.method='CASH' THEN c."shiftId" END AS "cashShiftId",
       coalesce(c.revision,0) AS "tenderRevision"
FROM "FinancialLedgerEntry" l
LEFT JOIN LATERAL (
  SELECT revision,method,"shiftId" FROM "TenderCorrection" WHERE "businessId"=l."businessId" AND "entryId"=l.id
  ORDER BY revision DESC LIMIT 1
) c ON true;
