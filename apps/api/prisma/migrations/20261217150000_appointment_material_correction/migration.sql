-- AlterTable
ALTER TABLE "InventoryMovement" ADD COLUMN     "correctionOperationId" TEXT,
ADD COLUMN     "originalMovementId" TEXT;

-- CreateTable
CREATE TABLE "AppointmentMaterialCorrection" (
    "businessId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "operationId" TEXT NOT NULL,
    "previousOperationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppointmentMaterialCorrection_pkey" PRIMARY KEY ("businessId","appointmentId","revision")
);

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentMaterialCorrection_businessId_operationId_key" ON "AppointmentMaterialCorrection"("businessId", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentMaterialCorrection_businessId_appointmentId_oper_key" ON "AppointmentMaterialCorrection"("businessId", "appointmentId", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentMaterialCorrection_businessId_appointmentId_prev_key" ON "AppointmentMaterialCorrection"("businessId", "appointmentId", "previousOperationId");

-- CreateIndex
CREATE INDEX "InventoryMovement_businessId_originalMovementId_idx" ON "InventoryMovement"("businessId", "originalMovementId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryMovement_businessId_appointmentId_productId_id_key" ON "InventoryMovement"("businessId", "appointmentId", "productId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryMovement_businessId_correctionOperationId_original_key" ON "InventoryMovement"("businessId", "correctionOperationId", "originalMovementId");

-- AddForeignKey
ALTER TABLE "AppointmentMaterialCorrection" ADD CONSTRAINT "AppointmentMaterialCorrection_businessId_appointmentId_fkey" FOREIGN KEY ("businessId", "appointmentId") REFERENCES "Appointment"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentMaterialCorrection" ADD CONSTRAINT "AppointmentMaterialCorrection_businessId_operationId_fkey" FOREIGN KEY ("businessId", "operationId") REFERENCES "InventoryOperation"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentMaterialCorrection" ADD CONSTRAINT "AppointmentMaterialCorrection_businessId_previousOperation_fkey" FOREIGN KEY ("businessId", "previousOperationId") REFERENCES "InventoryOperation"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_businessId_appointmentId_correctionOpera_fkey" FOREIGN KEY ("businessId", "appointmentId", "correctionOperationId") REFERENCES "AppointmentMaterialCorrection"("businessId", "appointmentId", "operationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_businessId_appointmentId_productId_origi_fkey" FOREIGN KEY ("businessId", "appointmentId", "productId", "originalMovementId") REFERENCES "InventoryMovement"("businessId", "appointmentId", "productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Correction rows must always be attached to a revision and an original
-- movement of the same appointment, product and tenant (composite FKs above).
ALTER TABLE "AppointmentMaterialCorrection"
  ADD CONSTRAINT "AppointmentMaterialCorrection_revision_check"
  CHECK ("revision" > 0 AND "operationId" <> "previousOperationId");

ALTER TABLE "InventoryMovement"
  ADD CONSTRAINT "InventoryMovement_correction_link_check"
  CHECK (("correctionOperationId" IS NULL AND "originalMovementId" IS NULL)
    OR ("correctionOperationId" IS NOT NULL AND "originalMovementId" IS NOT NULL
      AND "appointmentId" IS NOT NULL AND "originalMovementId" <> id));

-- Keep the existing appointment OUT-only rule for original consumption.
-- Only a linked, auditable correction may return physical stock.
ALTER TABLE "InventoryMovement"
  ADD CONSTRAINT "InventoryMovement_material_cost_v2_check" CHECK (
    ("appointmentId" IS NULL OR direction = 'OUT' OR "correctionOperationId" IS NOT NULL) AND (
      ("unitCost" IS NULL AND "costCurrency" IS NULL) OR
      ("appointmentId" IS NOT NULL AND "unitCost" IS NOT NULL AND "unitCost" >= 0
        AND "costCurrency" IS NOT NULL AND "costCurrency" ~ '^[A-Z]{3}$')
    )
  );
ALTER TABLE "InventoryMovement" DROP CONSTRAINT "InventoryMovement_material_cost_check";
ALTER TABLE "InventoryMovement" RENAME CONSTRAINT "InventoryMovement_material_cost_v2_check" TO "InventoryMovement_material_cost_check";
