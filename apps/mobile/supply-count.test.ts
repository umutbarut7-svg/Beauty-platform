import { expect, it } from "vitest";
import { recountSupply } from "./supply-count";
const source = "item\tPiece\t5\t8\tADET\r\npowder\tPack\t3\t30,00\t100\t25\r\n";
it("replaces, never adds, the measured remainder and preserves price and other SKUs", () => {
  const next = recountSupply(source, "POWDER", "2", "8,125");
  expect(next.input).toBe(
    "item\tPiece\t5\t8\tADET\npowder\tPack\t2\t30,00\t100\t8,125",
  );
  expect(next.products[1]?.openingQuantity).toBe("208.125");
  expect(next.counted).toBe("102,44 TL");
  const cleared = recountSupply(next.input, "POWDER", "0", "");
  expect(cleared.products[1]?.openingQuantity).toBe("0.000");
  expect(cleared.looseGrams.POWDER).toBeUndefined();
  expect(recountSupply(cleared.input, "ITEM", "3", "").counted).toBe(
    "24,00 TL",
  );
});
it.each([
  ["MISSING", "1", ""],
  ["ITEM", "1", "4"],
  ["POWDER", "1.5", ""],
  ["POWDER", "-1", ""],
  ["POWDER", "2", "1\t2"],
  ["ITEM", "3\n4", ""],
  ["POWDER", "", "0"],
])("rejects invalid recount for %s", (sku, count, loose) => {
  expect(() => recountSupply(source, sku, count, loose)).toThrow();
});

it("preserves variant identity and the blank open-gram cell through a physical recount", () => {
  const row =
    "powder\tPack\t3\t30,00\t100\t25\tVARYANT\tSynthetic\t7.1\tModel\tSeries\t50-65";
  const next = recountSupply(row, "POWDER", "2", "");
  expect(next.input).toBe(
    "powder\tPack\t2\t30,00\t100\t\tVARYANT\tSynthetic\t7.1\tModel\tSeries\t50-65",
  );
  expect(next.products[0]).toMatchObject({
    brand: "Synthetic",
    colorCode: "7.1",
    modelName: "Model",
    seriesName: "Series",
    lengthCm: "50-65",
    packageNetQuantity: "100",
    openingQuantity: "200.000",
    unitCost: "0.300000",
  });
  expect(next.counted).toBe("60,00 TL");
});
