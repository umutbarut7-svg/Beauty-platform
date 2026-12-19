import { createHash } from "node:crypto";
import { b2bVariantKey, b2bVariantLabel } from "@beauty-platform/types";
import { captureB2BVariant } from "../b2b/b2b-variant.js";
import type { InventoryUnit } from "@beauty-platform/types";

// Public identity includes only the explicitly published catalogue metadata.
// No stock quantity, internal cost, supplier record or revision is disclosed.
export function publicProductVariant(
  product: Parameters<typeof captureB2BVariant>[0] & {
    sku: string;
    name: string;
    unit: InventoryUnit;
  },
) {
  const variant = {
    ...captureB2BVariant(product),
    sku: product.sku,
    unit: product.unit,
  };
  return {
    variantKey: createHash("sha256")
      .update(JSON.stringify([product.name, b2bVariantKey(variant)]))
      .digest("hex"),
    variantLabel: b2bVariantLabel(variant),
  };
}

// Keep administrative inventory accessible even if historic metadata needs
// repair. No identity key is presented for an unverified variant.
export function optionalStockVariant(
  product: Parameters<typeof publicProductVariant>[0],
) {
  if (
    typeof product.name !== "string" ||
    typeof product.sku !== "string" ||
    !["G", "ML", "UNIT"].includes(product.unit)
  )
    return {};
  try {
    return publicProductVariant(product);
  } catch {
    return {};
  }
}
