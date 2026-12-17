import { businessInventory } from "@beauty-platform/types";

// Edit only the counted cells in a validated opening. Never infer a pack size
// or rewrite the supplier price when an operator changes a physical count.
export function recountSupply(
  source: string,
  sku: string,
  count: string,
  loose: string,
) {
  const before = businessInventory.previewSupplyOpening(source);
  const index = before.products.findIndex((p) => p.sku === sku);
  if (index < 0 || /[\r\n\t]/.test(count + loose))
    throw new Error("Sayım satırını kontrol et.");
  const rows = source.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const cells = rows[index]!.split("\t");
  cells[2] = count.trim();
  if (loose.trim()) cells[5] = loose.trim();
  else cells.length = 5;
  rows[index] = cells.join("\t");
  const input = rows.join("\n");
  return { input, ...businessInventory.previewSupplyOpening(input) };
}
