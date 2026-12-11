CREATE TABLE "OperatingExpense" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "day" CHAR(10) NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "memo" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reversalOfId" TEXT,
  CONSTRAINT "OperatingExpense_values_check" CHECK (
    "amountMinor" BETWEEN 1 AND 99999999999999 AND "currency" = 'TRY' AND
    "category" IN ('RENT', 'UTILITIES', 'SUPPLIES', 'SERVICES', 'OTHER') AND
    "day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND length(btrim("memo")) BETWEEN 1 AND 300 AND
    ("reversalOfId" IS NULL OR "reversalOfId" <> "id")
  ),
  CONSTRAINT "OperatingExpense_businessId_id_currency_key" UNIQUE ("businessId", "id", "currency"),
  CONSTRAINT "OperatingExpense_businessId_reversalOfId_currency_fkey"
    FOREIGN KEY ("businessId", "reversalOfId", "currency")
    REFERENCES "OperatingExpense"("businessId", "id", "currency") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OperatingExpense_businessId_requestId_key" ON "OperatingExpense"("businessId", "requestId");
CREATE UNIQUE INDEX "OperatingExpense_businessId_reversalOfId_key" ON "OperatingExpense"("businessId", "reversalOfId");
CREATE INDEX "OperatingExpense_businessId_day_id_idx" ON "OperatingExpense"("businessId", "day", "id");

CREATE FUNCTION orzell_keep_operating_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Operating expense records are append-only';
END;
$$;
CREATE TRIGGER orzell_operating_expense_append_only
BEFORE UPDATE OR DELETE ON "OperatingExpense"
FOR EACH ROW EXECUTE FUNCTION orzell_keep_operating_expense();

CREATE FUNCTION orzell_validate_expense_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "OperatingExpense" AS original
    WHERE original."id" = NEW."reversalOfId"
      AND original."businessId" = NEW."businessId"
      AND original."currency" = NEW."currency"
      AND original."reversalOfId" IS NULL
      AND original."category" = NEW."category"
      AND original."amountMinor" = NEW."amountMinor"
  ) THEN
    RAISE EXCEPTION 'Operating expense reversal must match its original';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER orzell_operating_expense_match_reversal
BEFORE INSERT ON "OperatingExpense"
FOR EACH ROW WHEN (NEW."reversalOfId" IS NOT NULL)
EXECUTE FUNCTION orzell_validate_expense_reversal();
