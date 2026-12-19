import { it, expect } from "vitest";
import {
  previewSupplyOpening,
  parseSupplyOpening,
  prepareProductImport,
} from "./business-inventory.js";
const rows = "A\tBrush\t4\t12,75\tadet\nB\tPowder\t3\t25\t37,5";
it("previews pieces and sealed packs exactly as submitted for private opening", () => {
  const products = parseSupplyOpening(rows);
  expect(products).toMatchObject([
    { unit: "UNIT", openingQuantity: "4", unitCost: "12.750000" },
    {
      unit: "G",
      openingQuantity: "112.500",
      packageNetQuantity: "37.5",
      unitCost: "0.666667",
    },
  ]);
  const key = "56781234-1234-4abc-8abc-123456789012";
  expect(prepareProductImport("shop", key, rows, "supplies").products).toEqual(
    products,
  );
  expect(() => prepareProductImport("shop", key, rows)).toThrow();
});
it.each(["", "0", "-1", "1.1111", "999999999999", "unit"])(
  "rejects ambiguous or overflowing packages %s",
  (net) => {
    expect(() => parseSupplyOpening("A\tPowder\t2\t10\t" + net)).toThrow();
  },
);
it("rejects duplicate SKUs and incomplete or zero-cost rows", () => {
  for (const raw of [
    rows + "\na\tX\t1\t1\tADET",
    "A\tX\t1\t0\tADET",
    "A\tX\t1\t2",
    "A\tX\t1.5\t2\t5",
  ])
    expect(() => parseSupplyOpening(raw)).toThrow();
});

it("retains original purchase value apart from six-place consumption estimates", () => {
  const opening = previewSupplyOpening("P\tPowder\t10000\t1\t3");
  expect(opening.purchase).toBe("10.000,00 TL");
  expect(opening.converted).toBe("9.999,99 TL");
});
it("counts open grams only once and separates sealed purchases from remaining stock", () => {
  const source =
    "A\tPowder\t2\t50\t100\t10,125\nB\tColour\t0\t20\t10\t21,25\nC\tBrush\t1\t4\tADET\t";
  const preview = previewSupplyOpening(source);
  expect(preview.purchase).toBe("104,00 TL");
  expect(preview.converted).toBe("151,56 TL");
  expect(preview.looseGrams).toEqual({ A: "10.125", B: "21.250" });
  expect(preview.products.map((p) => p.openingQuantity)).toEqual([
    "210.125",
    "21.250",
    "1",
  ]);
  expect(preview.products[0]).not.toHaveProperty("looseGrams");
});
it("rejects ambiguous piece weights, extra columns, signs, excess precision and stock overflow", () => {
  for (const fields of [
    "ADET\t1",
    "10\t1\t2",
    "10\t-1",
    "10\t0.0001",
    "999999999999\t1",
  ]) {
    expect(() =>
      parseSupplyOpening("A\tTest\t1\t1000000000\t" + fields),
    ).toThrow();
  }
});
it("rounds measured stock once across open containers before comparing unit cost", () => {
  expect(
    previewSupplyOpening("A\tTest\t0\t0,01\t3\t1\nB\tTest\t0\t0,01\t3\t1"),
  ).toMatchObject({ openValue: "0,01 TL", counted: "0,01 TL", rounding: null });
});
it.each([
  ["1", "10.001,00 TL", "-0,01 TL"],
  ["2", "20.002,00 TL", "+0,01 TL"],
])(
  "reports signed conversion drift separately from open stock at %s",
  (cost, counted, rounding) => {
    expect(
      previewSupplyOpening("A\tTest\t10000\t" + cost + "\t3\t3"),
    ).toMatchObject({ counted, rounding, openValue: cost + ",00 TL" });
  },
);

it("keeps optional brand and distinct SKU variant in the measured opening without changing its valuation", () => {
  const source =
    "A\tHair\t2\t120\tADET\t\tVARYANT\tSynthetic\t7.1\tWavy\tSeries\t50-65\nB\tPowder\t1\t20\t100\t5\tVARYANT\tBrand\t8.2";
  const preview = previewSupplyOpening(source);
  expect(preview.products[0]).toMatchObject({
    brand: "Synthetic",
    colorCode: "7.1",
    modelName: "Wavy",
    seriesName: "Series",
    lengthCm: "50-65",
    openingQuantity: "2",
    unitCost: "120.000000",
  });
  expect(preview.products[1]).toMatchObject({
    brand: "Brand",
    colorCode: "8.2",
    openingQuantity: "105.000",
    packageNetQuantity: "100",
  });
  expect(preview.counted).toBe("261,00 TL");
  expect(preview.converted).toBe("261,00 TL");
  expect(() =>
    previewSupplyOpening("A\tHair\t2\t120\tADET\t\tBrand\t7.1"),
  ).toThrow();
  expect(() =>
    previewSupplyOpening("A\tHair\t2\t120\tADET\t1\tVARYANT\tBrand"),
  ).toThrow();
});
