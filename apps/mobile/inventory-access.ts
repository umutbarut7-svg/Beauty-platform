import type { ProductImportRow } from "@beauty-platform/types";

// UI affordances only. The API independently checks current tenant permissions
// on every mutation, including retries of a previously accepted request.
export function inventoryAccess(scope: {
  canManageInventory?: boolean;
  canReadFinance?: boolean;
  canWriteFinance?: boolean;
}) {
  const manage = scope.canManageInventory === true;
  const readCost = scope.canReadFinance === true;
  const writeCost = manage && scope.canWriteFinance === true;
  return {
    manage,
    readCost,
    writeCost,
    canImport: (products: readonly Pick<ProductImportRow, "unitCost">[]) =>
      manage &&
      products.length > 0 &&
      (writeCost || products.every((p) => p.unitCost === undefined)),
  };
}
