import { it, expect } from "vitest";
import { parseProductRows } from "./product-import.js";
import { parse } from "./salon-import.js";
it("retains legacy catalogs and treats zero cost and unknown cost separately", () => {
  const row = "S1\tMaske\t\t125,50\tTRY\tG\t80";
  expect(parseProductRows(row)[0]).not.toHaveProperty("unitCost");
  expect(parseProductRows(row + "\t215,5\t0")[0]).toMatchObject({
    unitCost: "0",
    openingQuantity: "215.5",
  });
  expect(() =>
    parseProductRows(row.replace("\tG\t", "\tUNIT\t") + "\t1,2"),
  ).toThrow();
  expect(() => parseProductRows(row + "\t45\t0,1234567")).toThrow();
});
it("rejects conflicting initial rates and percentages outside 0–100", () => {
  expect(parse("Komisyonlar", "Ada\t12,55\tİlk oran")).toHaveLength(1);
  for (const row of [
    "Ada\t100,01\tOran",
    "Ada\t0\tOran\nAda\t30\tOran",
    "Ada\t-1\tOran",
  ])
    expect(() => parse("Komisyonlar", row)).toThrow();
});
