CREATE TABLE "PrivateCarePlan" (
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "area" TEXT NOT NULL CHECK ("area" IN ('hair','skin')),
  "revision" TEXT NOT NULL,
  "goal" VARCHAR(120) NOT NULL,
  "step" VARCHAR(220) NOT NULL,
  "date" VARCHAR(10) NOT NULL,
  "interval" INTEGER NOT NULL CHECK ("interval" IN (0,1,7,14,28,-1)),
  "remind" BOOLEAN NOT NULL DEFAULT FALSE,
  "completed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notice" TEXT NOT NULL,
  PRIMARY KEY ("ownerId","area")
);

CREATE FUNCTION purge_private_care() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "PrivateCarePlan" WHERE "ownerId" = NEW."id";
  RETURN NEW;
END;
$$;
CREATE TRIGGER purge_private_care_after_closure AFTER UPDATE OF "accountDeletedAt" ON "User"
FOR EACH ROW WHEN (NEW."accountDeletedAt" IS NOT NULL) EXECUTE FUNCTION purge_private_care();
