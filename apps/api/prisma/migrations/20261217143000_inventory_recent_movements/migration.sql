-- Support the private tenant-scoped latest movement dashboard without scanning
-- or sorting the full inventory ledger for each screen load.
CREATE INDEX "InventoryMovement_businessId_createdAt_id_idx"
ON "InventoryMovement"("businessId", "createdAt", "id");
