-- CreateTable
CREATE TABLE "ServiceMaterialRecipe" (
    "businessId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceMaterialRecipe_pkey" PRIMARY KEY ("businessId","serviceId")
);

-- CreateTable
CREATE TABLE "ServiceMaterialRecipeItem" (
    "businessId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(15,3) NOT NULL,
    "unit" "InventoryUnit" NOT NULL,
    "sku" TEXT NOT NULL,
    "brand" TEXT,
    "colorCode" VARCHAR(40),

    CONSTRAINT "ServiceMaterialRecipeItem_pkey" PRIMARY KEY ("businessId","serviceId","productId")
);

-- CreateIndex
CREATE INDEX "ServiceMaterialRecipeItem_businessId_productId_idx" ON "ServiceMaterialRecipeItem"("businessId", "productId");

-- AddForeignKey
ALTER TABLE "ServiceMaterialRecipe" ADD CONSTRAINT "ServiceMaterialRecipe_businessId_serviceId_fkey" FOREIGN KEY ("businessId", "serviceId") REFERENCES "Service"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceMaterialRecipeItem" ADD CONSTRAINT "ServiceMaterialRecipeItem_businessId_serviceId_fkey" FOREIGN KEY ("businessId", "serviceId") REFERENCES "ServiceMaterialRecipe"("businessId", "serviceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceMaterialRecipeItem" ADD CONSTRAINT "ServiceMaterialRecipeItem_businessId_productId_fkey" FOREIGN KEY ("businessId", "productId") REFERENCES "CatalogProduct"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Recipes are positive suggested quantities; counted units cannot be fractional.
ALTER TABLE "ServiceMaterialRecipe" ADD CONSTRAINT "ServiceMaterialRecipe_revision_check" CHECK ("revision" >= 1);
ALTER TABLE "ServiceMaterialRecipeItem" ADD CONSTRAINT "ServiceMaterialRecipeItem_quantity_check" CHECK ("quantity" > 0 AND ("unit" <> 'UNIT' OR "quantity" = trunc("quantity")));
