import { prepareProductImport } from "./business-inventory.js";
import {
  openingConfirmed,
  type OpeningConfirmation,
} from "./opening-confirmation.js";
import type { ProductImportRow } from "./mvp-inventory.js";
import { previewSupplyOpening } from "./product-import.js";

// Edit only the counted cells in a validated opening. Never infer a pack size
// or rewrite the supplier price when an operator changes a physical count.
export function recountSupply(
  source: string,
  sku: string,
  count: string,
  loose: string,
) {
  const before = previewSupplyOpening(source);
  const index = before.products.findIndex((p) => p.sku === sku);
  if (index < 0 || /[\r\n\t]/.test(count + loose))
    throw new Error("Sayım satırını kontrol et.");
  const rows = source.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const cells = rows[index]!.split("\t");
  cells[2] = count.trim();
  // The optional VARYANT tail starts at column seven. Keep an empty
  // sixth cell when clearing open grams so the product identity cannot shift.
  if (loose.trim() || cells.length > 6) cells[5] = loose.trim();
  else cells.length = 5;
  rows[index] = cells.join("\t");
  const input = rows.join("\n");
  return { input, ...previewSupplyOpening(input) };
}

// Retain the initial physical quantities and exact aggregate only for this draft.
// Recounting a second SKU must not reset the comparison to the first edit.
type Opening = ReturnType<typeof previewSupplyOpening>;
type Baseline = { minor: string; quantities: Map<string, string | undefined> };
export function supplyReview(
  { products, ...totals }: Opening,
  baseline?: Baseline,
) {
  const origin = baseline ?? {
    minor: totals.countedMinor,
    quantities: new Map(products.map((p) => [p.sku, p.openingQuantity])),
  };
  const changed = products.filter(
    (p) => origin.quantities.get(p.sku) !== p.openingQuantity,
  );
  const delta = BigInt(totals.countedMinor) - BigInt(origin.minor);
  return {
    ...totals,
    origin,
    changed: changed.length,
    deltaMinor: delta.toString(),
  };
}

// Bind the explicitly checked physical count to the exact source and scope.
// The confirmed import still owns server-side authorization and idempotency.
export function prepareVerifiedSupplyOpening(
  businessId: string,
  requestId: string,
  scope: string,
  source: string,
  preview: readonly ProductImportRow[],
  confirmation: OpeningConfirmation | undefined,
) {
  if (!openingConfirmed(confirmation, scope, source))
    throw new Error("Fiziksel sayım onayı değişti.");
  const command = prepareProductImport(
    businessId,
    requestId,
    source,
    "supplies",
  );
  if (JSON.stringify(command.products) !== JSON.stringify(preview))
    throw new Error("Açılış önizlemesi değişti.");
  return command;
}
