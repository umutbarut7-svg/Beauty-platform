import { expect, it } from "vitest";
import {
  normalizeProductVariant,
  productVariantLabel,
} from "./product-variant.js";
import { parseProduct } from "./business-inventory.js";

it("keeps optional structured SKU variant data canonical without inferring a length", () => {
  expect(normalizeProductVariant({})).toEqual({});
  expect(
    normalizeProductVariant({
      modelName: " Wavy ",
      seriesName: " Series ",
      lengthCm: "50 – 65",
    }),
  ).toEqual({
    modelName: "Wavy",
    seriesName: "Series",
    lengthCm: "50-65",
  });
  expect(normalizeProductVariant({ lengthCm: "50-50" })).toEqual({
    lengthCm: "50",
  });
});
it.each(["65-50", "0", "301", "50 cm", "050", "A", "5\n0"])(
  "rejects invalid length %s",
  (lengthCm) => {
    expect(() => normalizeProductVariant({ lengthCm })).toThrow();
  },
);
it("does not allow a pasted instruction or tab in model metadata and shows verified variant data in inventory", () => {
  expect(() => normalizeProductVariant({ modelName: "=1+1" })).toThrow();
  expect(() =>
    normalizeProductVariant({ seriesName: "series\tname" }),
  ).toThrow();
  const product = parseProduct(
    {
      businessId: "shop",
      id: "product",
      sku: "SAMPLE",
      name: "Synthetic",
      brand: "Brand",
      modelName: "Wavy",
      seriesName: "Series",
      lengthCm: "50-65",
      colorCode: "7.1",
      description: null,
      price: "10",
      currency: "TRY",
      unit: "UNIT",
      stockQuantity: "0",
      lowStockThreshold: "0",
      isActive: true,
      isPublic: false,
      revision: 0,
    },
    "shop",
  );
  expect(productVariantLabel(product)).toBe(
    "Brand · Series · Wavy · 50-65 cm · 7.1 · SAMPLE",
  );
});
