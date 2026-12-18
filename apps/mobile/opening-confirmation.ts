import type { ProductImportRow } from "@beauty-platform/types";

export type OpeningConfirmation = { scope: string; source: string };

export function requiresOpeningConfirmation(
  products: readonly Pick<ProductImportRow, "openingQuantity">[],
  supplies: boolean,
) {
  return (
    supplies || products.some((row) => Number(row.openingQuantity ?? "0") > 0)
  );
}

export function openingConfirmed(
  confirmation: OpeningConfirmation | undefined,
  scope: string,
  source: string,
) {
  return confirmation?.scope === scope && confirmation.source === source;
}
