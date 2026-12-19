import { expect, it } from "vitest";
import { emptyProductDraft, previewNewProduct } from "./new-product-draft.js";
import { prepareProductImport } from "./business-inventory.js";
it("serializes identical validated variant and currency into the confirmed private zero-stock import", () => {
  const result = previewNewProduct(
    {
      ...emptyProductDraft(),
      sku: "0001234567890",
      name: "Synthetic variant",
      brand: "Sample",
      seriesName: "Gold",
      modelName: "Wavy",
      lengthCm: "50–65",
      colorCode: "7.1",
      unit: "G",
      packageNet: "450,5",
      price: "35,5",
      threshold: "2,5",
      cost: "0",
    },
    true,
    "EUR",
  );
  expect(result.row).toMatchObject({
    sku: "0001234567890",
    currency: "EUR",
    openingQuantity: "0",
    price: "35.5",
    seriesName: "Gold",
    modelName: "Wavy",
    lengthCm: "50-65",
    colorCode: "7.1",
    packageNetQuantity: "450.5",
    unitCost: "0",
  });
  const command = prepareProductImport(
    "business",
    "00000000-0000-4000-8000-000000000000",
    result.paste,
  );
  expect(command.products).toEqual([result.row]);
  expect(command.products[0]).not.toHaveProperty("isPublic");
});
it("keeps authorization and business currency validation before any import", () => {
  const draft = { ...emptyProductDraft(), sku: "B", name: "Synthetic" };
  expect(() =>
    previewNewProduct({ ...draft, cost: "0" }, false, "TRY"),
  ).toThrow();
  expect(() => previewNewProduct(draft, false, "INVALID")).toThrow();
  expect(() =>
    previewNewProduct({ ...draft, modelName: "=formula" }, true, "TRY"),
  ).toThrow();
});
