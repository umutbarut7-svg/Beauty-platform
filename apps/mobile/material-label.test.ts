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
