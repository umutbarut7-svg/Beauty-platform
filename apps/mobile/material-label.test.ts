import { expect, it } from "vitest";
import { materialLabel } from "./material-label";
it("keeps same-name colours distinct in selection, review and correction history", () => {
  const product = {
    name: "Tint",
    brand: "Sample",
    colorCode: "A-01",
    sku: "S1",
  };
  const label = materialLabel(product);
  expect(label).toBe("Tint · Sample · A-01 · S1");
  expect(
    materialLabel({
      productName: "Tint",
      brand: "Sample",
      colorCode: "A-01",
      sku: "S1",
    }),
  ).toBe(label);
  for (const change of [
    { brand: "Other" },
    { colorCode: "A-02" },
    { sku: "S2" },
  ])
    expect(materialLabel({ ...product, ...change })).not.toBe(label);
  expect(materialLabel({ ...product, brand: null, colorCode: null })).toBe(
    "Tint · S1",
  );
});

it("distinguishes product model, series and length during material selection", () => {
  const product = {
    name: "Sample hair",
    sku: "SKU-1",
    modelName: "Wavy",
    seriesName: "Series",
    lengthCm: "50-65",
  };
  expect(materialLabel(product)).toBe(
    "Sample hair · Series · Wavy · 50-65 cm · SKU-1",
  );
  expect(materialLabel({ ...product, sku: "SKU-2", lengthCm: "70" })).toBe(
    "Sample hair · Series · Wavy · 70 cm · SKU-2",
  );
});
