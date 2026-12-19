import { businessInventory } from "@beauty-platform/types";

type Product = businessInventory.ScopedProduct;
type Count = Parameters<typeof businessInventory.physicalStockCount>[2];

/** A count preview belongs to one authenticated business and product snapshot. */
export function physicalCountScope(scope: string, product: Product) {
  return JSON.stringify([
    scope,
    product.businessId,
    product.id,
    product.revision,
    product.unit,
    product.stockQuantity,
    product.packageNetQuantity,
    product.isActive,
  ]);
}

export function previewPhysicalCount(
  scope: string,
  businessId: string,
  product: Product,
  count: Count,
) {
  return {
    scope: physicalCountScope(scope, product),
    ...businessInventory.physicalStockCount(businessId, product, count),
  };
}
export type PhysicalCountReview = ReturnType<typeof previewPhysicalCount>;

export function confirmedPhysicalCount(
  preview: PhysicalCountReview,
  scope: string,
  product: Product,
  allowed: boolean,
): businessInventory.ConfirmedStockMovement | null {
  if (
    !allowed ||
    !product.isActive ||
    preview.scope !== physicalCountScope(scope, product)
  )
    return null;
  return preview.command;
}
