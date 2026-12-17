-- Separate explicitly confirmed shades from SKU/name; never backfill guesses.
ALTER TABLE "CatalogProduct" ADD COLUMN "colorCode" VARCHAR(40);
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_colorCode_check"
  CHECK ("colorCode" IS NULL OR "colorCode" ~ '^[A-Za-z0-9][A-Za-z0-9. /+_-]{0,39}$');
