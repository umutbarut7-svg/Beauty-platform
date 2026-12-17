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
