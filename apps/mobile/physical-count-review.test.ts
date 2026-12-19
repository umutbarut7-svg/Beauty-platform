import { describe, expect, it } from "vitest";
import { businessInventory } from "@beauty-platform/types";
import {
  confirmedPhysicalCount,
  previewPhysicalCount,
} from "./physical-count-review";

const product = businessInventory.parseProduct(
  {
    id: "item",
    businessId: "shop",
    sku: "SYNTH",
    name: "Synthetic",
    brand: null,
    description: null,
    price: "10",
    currency: "TRY",
    unit: "G",
    stockQuantity: "950.125",
    lowStockThreshold: "20",
    isActive: true,
    isPublic: false,
    revision: 7,
    packageNetQuantity: "450",
  },
  "shop",
);
const scope = "actor:shop";

describe("mobile physical count confirmation", () => {
  it("accepts the scoped measured difference, not a fresh unconfirmed quantity", () => {
    const review = previewPhysicalCount(scope, "shop", product, {
      wholePackages: "2",
      looseQuantity: "40,25",
    });
    expect(confirmedPhysicalCount(review, scope, product, true)).toMatchObject({
      businessId: "shop",
      productId: "item",
      direction: "OUT",
      quantity: "9.875",
      expectedAfter: "940.250",
      expectedRevision: 7,
    });
  });
  it("rejects stale identity, stock, packaging, revision, and permission or pending state", () => {
    const review = previewPhysicalCount(scope, "shop", product, { total: "0" });
    expect(
      confirmedPhysicalCount(review, "other:shop", product, true),
    ).toBeNull();
    expect(confirmedPhysicalCount(review, scope, product, false)).toBeNull();
    for (const changed of [
      { businessId: "other" },
      { id: "other" },
      { revision: 8 },
      { stockQuantity: "1" },
      { packageNetQuantity: "500" },
      { isActive: false },
      { unit: "ML" as const },
    ]) {
      expect(
        confirmedPhysicalCount(review, scope, { ...product, ...changed }, true),
      ).toBeNull();
    }
  });
  it("never writes a matching count but permits an expressly counted zero", () => {
    expect(
      confirmedPhysicalCount(
        previewPhysicalCount(scope, "shop", product, { total: "950,125" }),
        scope,
        product,
        true,
      ),
    ).toBeNull();
    expect(
      confirmedPhysicalCount(
        previewPhysicalCount(scope, "shop", product, { total: "0" }),
        scope,
        product,
        true,
      ),
    ).toMatchObject({ direction: "OUT", expectedAfter: "0.000" });
  });
});
