-- Stock remains denominated in the confirmed consumption unit (G or ML).
ALTER TABLE "CatalogProduct" ADD COLUMN "packageNetQuantity" DECIMAL(15,3);
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_packageNetQuantity_check"
  CHECK ("packageNetQuantity" IS NULL OR ("unit" IN ('G','ML') AND "packageNetQuantity" > 0));
