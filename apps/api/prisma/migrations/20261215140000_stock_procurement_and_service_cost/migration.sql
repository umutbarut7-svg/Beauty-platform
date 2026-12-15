ALTER TABLE "CatalogProduct" ADD COLUMN "unitCost" DECIMAL(16,6), ADD COLUMN "costCurrency" CHAR(3);
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_unitCost_check" CHECK (
  ("unitCost" IS NULL AND "costCurrency" IS NULL) OR
  ("unitCost" IS NOT NULL AND "unitCost" >= 0 AND "costCurrency" IS NOT NULL AND "costCurrency" ~ '^[A-Z]{3}$')
);

ALTER TABLE "InventoryMovement" ADD COLUMN "appointmentId" TEXT, ADD COLUMN "unitCost" DECIMAL(16,6), ADD COLUMN "costCurrency" CHAR(3);
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_businessId_appointmentId_fkey"
  FOREIGN KEY ("businessId", "appointmentId") REFERENCES "Appointment"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_material_cost_check" CHECK (
  ("appointmentId" IS NULL OR direction = 'OUT') AND (
    ("unitCost" IS NULL AND "costCurrency" IS NULL) OR
    ("appointmentId" IS NOT NULL AND "unitCost" IS NOT NULL AND "unitCost" >= 0 AND "costCurrency" IS NOT NULL AND "costCurrency" ~ '^[A-Z]{3}$')
  )
);
CREATE INDEX "InventoryMovement_businessId_appointmentId_idx"
  ON "InventoryMovement"("businessId", "appointmentId");
CREATE INDEX "InventoryOperation_appointment_receipt_idx"
  ON "InventoryOperation"("businessId", (response->>'appointmentId'))
  WHERE response->>'kind' = 'APPOINTMENT_CONSUMPTION';

ALTER TABLE "B2BQuoteRequest" ADD COLUMN "stockProductId" TEXT, ADD COLUMN "orderRecordedAt" TIMESTAMP(3),
  ADD COLUMN "receivedQuantity" DECIMAL(15,3) NOT NULL DEFAULT 0;
ALTER TABLE "B2BQuoteRequest" ADD CONSTRAINT "B2BQuoteRequest_buyerBusinessId_stockProductId_fkey"
  FOREIGN KEY ("buyerBusinessId", "stockProductId") REFERENCES "CatalogProduct"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "B2BQuoteRequest" ADD CONSTRAINT "B2BQuoteRequest_receipt_quantity_check" CHECK (
  "receivedQuantity" >= 0 AND "receivedQuantity" <= quantity
  AND (unit <> 'UNIT' OR trunc("receivedQuantity") = "receivedQuantity")
  AND (
    ("stockProductId" IS NULL AND "orderRecordedAt" IS NULL AND "receivedQuantity" = 0)
    OR ("stockProductId" IS NOT NULL AND "orderRecordedAt" IS NOT NULL AND "quotedUnitPrice" IS NOT NULL
      AND currency IS NOT NULL AND (status = 'QUOTED' OR (status = 'CANCELLED' AND "receivedQuantity" = 0)))
  )
);
