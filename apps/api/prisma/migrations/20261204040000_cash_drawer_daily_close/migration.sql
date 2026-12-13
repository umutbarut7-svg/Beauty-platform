ALTER TABLE "CashShift" ADD COLUMN "closingVarianceReason" TEXT;
ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_closingVarianceReason_check" CHECK (
  "closingVarianceReason" IS NULL OR (
    "closedAt" IS NOT NULL AND "closingVarianceMinor" IS NOT NULL AND "closingVarianceMinor" <> 0
    AND length(btrim("closingVarianceReason")) BETWEEN 1 AND 500
  )
);
CREATE UNIQUE INDEX "CashShift_businessId_id_currency_key" ON "CashShift"("businessId", "id", "currency");
CREATE INDEX "CashShift_businessId_closedAt_idx" ON "CashShift"("businessId", "closedAt");
CREATE INDEX "PromotionRedemption_businessId_createdAt_idx" ON "PromotionRedemption"("businessId", "createdAt");

CREATE TYPE "CashDrawerDirection" AS ENUM ('IN', 'OUT');
CREATE TABLE "CashDrawerMovement" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "direction" "CashDrawerDirection" NOT NULL,
  "amountMinor" BIGINT NOT NULL CHECK ("amountMinor" > 0),
  "reason" TEXT NOT NULL CHECK (length(btrim("reason")) BETWEEN 1 AND 500),
  "actorId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CashDrawerMovement_businessId_shiftId_currency_fkey"
    FOREIGN KEY ("businessId", "shiftId", "currency") REFERENCES "CashShift"("businessId", "id", "currency")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CashDrawerMovement_businessId_requestId_key" ON "CashDrawerMovement"("businessId", "requestId");
CREATE INDEX "CashDrawerMovement_businessId_shiftId_createdAt_idx" ON "CashDrawerMovement"("businessId", "shiftId", "createdAt");
CREATE INDEX "CashDrawerMovement_businessId_createdAt_idx" ON "CashDrawerMovement"("businessId", "createdAt");

CREATE FUNCTION "orzell_reject_financial_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Financial history is append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "CashDrawerMovement_immutable" BEFORE UPDATE OR DELETE ON "CashDrawerMovement"
  FOR EACH ROW EXECUTE FUNCTION "orzell_reject_financial_mutation"();
CREATE TRIGGER "FinancialLedgerEntry_immutable" BEFORE UPDATE OR DELETE ON "FinancialLedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION "orzell_reject_financial_mutation"();
CREATE TRIGGER "RefundRecord_immutable" BEFORE UPDATE OR DELETE ON "RefundRecord"
  FOR EACH ROW EXECUTE FUNCTION "orzell_reject_financial_mutation"();

CREATE FUNCTION "orzell_protect_cash_shift"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Cash shift history cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF OLD."closedAt" IS NOT NULL
    OR ROW(OLD.id, OLD."businessId", OLD.currency, OLD."openingMinor", OLD."openedAt", OLD."openedById")
      IS DISTINCT FROM ROW(NEW.id, NEW."businessId", NEW.currency, NEW."openingMinor", NEW."openedAt", NEW."openedById")
    OR NEW."closedAt" IS NULL OR NEW."expectedClosingMinor" IS NULL OR NEW."closingVarianceMinor" IS NULL
    OR (NEW."closingVarianceMinor" <> 0 AND NEW."closingVarianceReason" IS NULL)
  THEN
    RAISE EXCEPTION 'Cash shifts can only be closed once with a reconciliation record' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "CashShift_protect_history" BEFORE UPDATE OR DELETE ON "CashShift"
  FOR EACH ROW EXECUTE FUNCTION "orzell_protect_cash_shift"();
