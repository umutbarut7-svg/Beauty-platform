import { expect, it } from "vitest";
import { emptyProductDraft, previewNewProduct } from "./new-product-draft";

it("keeps a manually entered barcode's leading zeros and creates no stock", () => {
  const result = previewNewProduct(
    {
      ...emptyProductDraft(),
      sku: "0123456789012",
      name: "Sample",
      colorCode: "7.1",
    },
    false,
  );
  expect(result.row).toMatchObject({
    sku: "0123456789012",
    name: "Sample",
    colorCode: "7.1",
    openingQuantity: "0",
    price: "0",
  });
  expect(result.row).not.toHaveProperty("unitCost");
});
it("accepts a barcode-free SKU, measured packaging and an explicitly zero cost", () => {
  const result = previewNewProduct(
    {
      ...emptyProductDraft(),
      sku: "sample-variant",
      name: "Sample",
      brand: "Brand",
      modelName: "Wavy",
      seriesName: "Synthetic",
      lengthCm: "50–65",
      unit: "ML",
      packageNet: "75,5",
      cost: "0",
    },
    true,
  );
  expect(result.row).toMatchObject({
    sku: "SAMPLE-VARIANT",
    unit: "ML",
    modelName: "Wavy",
    seriesName: "Synthetic",
    lengthCm: "50-65",
    packageNetQuantity: "75.5",
    unitCost: "0",
    openingQuantity: "0",
  });
});
it.each([
  { cost: "1" },
  { packageNet: "10" },
  { colorCode: "!" },
  { lengthCm: "65-50" },
  { modelName: "=fake" },
  { name: "Sample\tInjected" },
  { unit: "G" as const, packageNet: "0" },
])("rejects unsafe or unauthorized fields %j", (change) => {
  expect(() =>
    previewNewProduct(
      { ...emptyProductDraft(), sku: "A", name: "Sample", ...change },
      false,
    ),
  ).toThrow();
});
