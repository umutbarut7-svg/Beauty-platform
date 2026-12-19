import { normalizeProductVariant } from "./product-variant.js";
import type { InventoryUnit } from "./mvp-inventory.js";
import { parseProductRows } from "./product-import.js";

export type NewProductDraft = {
  sku: string;
  name: string;
  brand: string;
  colorCode: string;
  modelName: string;
  seriesName: string;
  lengthCm: string;
  unit: InventoryUnit;
  packageNet: string;
  price: string;
  threshold: string;
  cost: string;
};

export const emptyProductDraft = (): NewProductDraft => ({
  sku: "",
  name: "",
  brand: "",
  colorCode: "",
  modelName: "",
  seriesName: "",
  lengthCm: "",
  unit: "UNIT",
  packageNet: "",
  price: "0",
  threshold: "0",
  cost: "",
});

// Keep creation and physical stock counting independent. The confirmed import
// API creates a private product with zero balance; later counted movements use
// the existing receipt, authorization, cost and revision controls.
export function previewNewProduct(
  draft: NewProductDraft,
  canWriteCost: boolean,
  currency = "TRY",
) {
  if (Object.values(draft).some((value) => /[\r\n\t]/.test(value)))
    throw new Error("Ürün alanlarında satır veya sekme kullanma.");
  if (!canWriteCost && draft.cost.trim())
    throw new Error("Maliyet için finans yönetimi yetkisi gerekiyor.");
  const colorCode = draft.colorCode.trim();
  if (!/^(?:[A-Za-z0-9][A-Za-z0-9. /+_-]{0,39})?$/.test(colorCode))
    throw new Error("Renk kodunu kontrol et.");
  const packageNetQuantity = draft.packageNet.trim().replace(",", ".");
  if (
    packageNetQuantity &&
    (draft.unit === "UNIT" ||
      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(packageNetQuantity) ||
      Number(packageNetQuantity) <= 0)
  )
    throw new Error(
      "Paket net miktarını gram veya mililitre olarak kontrol et.",
    );
  const variant = normalizeProductVariant(draft);
  const details = [
    colorCode,
    variant.modelName ?? "",
    variant.seriesName ?? "",
    variant.lengthCm ?? "",
    packageNetQuantity,
  ];
  const paste = [
    draft.sku,
    draft.name,
    draft.brand,
    draft.price,
    currency,
    draft.unit,
    draft.threshold,
    "0",
    draft.cost,
    ...(details.some(Boolean) ? ["VARYANT", ...details] : []),
  ].join("\t");
  return { paste, row: parseProductRows(paste)[0]! };
}
