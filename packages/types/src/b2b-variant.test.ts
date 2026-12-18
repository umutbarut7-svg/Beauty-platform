import { describe, expect, it } from "vitest";
import {
  b2bKnownVariantMatches,
  b2bQuoteVariantLabel,
  b2bVariantKey,
  b2bVariantSnapshot,
  findPurchaseStockProducts,
  readB2BVariantSnapshot,
  verifyB2BRequestedVariant,
  type B2BProduct,
  type B2BQuote,
} from "./mvp-b2b.js";
import type { MvpApiClient } from "./mvp-client.js";

const product: B2BProduct = {
  id: "product",
  sku: "S-1",
  name: "Synthetic product",
  brand: "Example",
  unit: "G",
  price: "10",
  currency: "TRY",
  description: null,
  modelName: "Care",
  seriesName: "Series",
  colorCode: "T-01",
  packageNetQuantity: "450.000",
};
const snapshot = b2bVariantSnapshot(product);
const quote = {
  id: "quote",
  buyerBusinessId: "buyer",
  sku: product.sku,
  unit: product.unit,
  variantSnapshot: snapshot,
} as B2BQuote;

describe("B2B frozen product variant", () => {
  it("normalizes canonical quantity and retains explicitly known fields", () => {
    expect(snapshot).toEqual({
      brand: "Example",
      modelName: "Care",
      seriesName: "Series",
      colorCode: "T-01",
      lengthCm: null,
      packageNetQuantity: "450",
    });
    expect(readB2BVariantSnapshot(snapshot)).toEqual(snapshot);
    expect(b2bQuoteVariantLabel(quote)).toContain("450 g / paket");
    expect(b2bVariantKey(product)).toEqual(
      b2bVariantKey({ ...product, packageNetQuantity: "450" }),
    );
  });
  it("rejects same-unit products with a different or missing known variant", () => {
    for (const different of [
      { colorCode: "T-02" },
      { modelName: "Other" },
      { seriesName: null },
      { brand: "Other" },
      { packageNetQuantity: "900" },
    ]) {
      expect(
        b2bKnownVariantMatches(
          snapshot,
          b2bVariantSnapshot({
            ...product,
            ...different,
          }),
        ),
      ).toBe(false);
    }
    expect(
      b2bKnownVariantMatches(
        snapshot,
        b2bVariantSnapshot({
          ...product,
          brand: "EXAMPLE",
          lengthCm: "50-65",
        }),
      ),
    ).toBe(true);
  });
  it("does not infer unidentified historic variants and rejects corrupted snapshots", () => {
    expect(readB2BVariantSnapshot(undefined)).toBeNull();
    expect(
      b2bQuoteVariantLabel({ ...quote, variantSnapshot: undefined }),
    ).toContain("Varyant bilgisi belirtilmemiş");
    for (const invalid of [
      {},
      { ...snapshot, private: true },
      { ...snapshot, packageNetQuantity: "450.000" },
      { ...snapshot, colorCode: "invalid\n" },
    ]) {
      expect(() => readB2BVariantSnapshot(invalid)).toThrow();
    }
  });
  it("verifies the exact selected quote variant and rejects server drift", () => {
    expect(() => verifyB2BRequestedVariant(quote, product)).not.toThrow();
    expect(() =>
      verifyB2BRequestedVariant(quote, {
        ...product,
        colorCode: "T-02",
      }),
    ).toThrow();
    expect(() =>
      verifyB2BRequestedVariant(
        {
          ...quote,
          variantSnapshot: null,
        },
        product,
      ),
    ).toThrow();
  });
  it("fails closed if a stock candidate violates the supplier variant", async () => {
    const search = (row: unknown) =>
      findPurchaseStockProducts(
        {
          request: async () => ({
            businessId: "buyer",
            quoteId: "quote",
            items: [row],
          }),
        } as unknown as MvpApiClient,
        "buyer",
        quote,
        "Care",
      );
    await expect(search(product)).resolves.toMatchObject([
      { colorCode: "T-01" },
    ]);
    await expect(
      search({ ...product, packageNetQuantity: "900" }),
    ).rejects.toThrow();
  });
});
