ALTER TABLE "Service"
  ADD COLUMN "serviceGroup" VARCHAR(60),
  ADD COLUMN "subgroup" VARCHAR(60),
  ADD COLUMN "series" VARCHAR(60),
  ADD COLUMN "modelName" VARCHAR(60),
  ADD COLUMN "measure" VARCHAR(60),
  ADD CONSTRAINT "Service_option_complete" CHECK (
    ("serviceGroup" IS NULL AND "subgroup" IS NULL AND "series" IS NULL AND "modelName" IS NULL AND "measure" IS NULL)
    OR ("serviceGroup" IS NOT NULL AND "modelName" IS NOT NULL AND length(trim("serviceGroup")) > 0 AND length(trim("modelName")) > 0)
  );
