import { expect, it } from "vitest";
import {
  prepareVerifiedSupplyOpening,
  recountSupply,
  supplyReview,
} from "./supply-count.js";
import { previewSupplyOpening } from "./product-import.js";
const source =
  "SAMPLE\tSynthetic\t3\t30,00\t100\t25\nPIECE\tSynthetic piece\t2\t10\tADET";
const scope = JSON.stringify(["operator", "business"]);
const uuid = "00000000-0000-4000-8000-000000000000";
it("binds the exact revised measured quantities and purchase cost to an explicitly confirmed import", () => {
  const first = previewSupplyOpening(source);
  const baseline = supplyReview(first);
  const next = recountSupply(source, "SAMPLE", "2", "8,125");
  const reviewed = supplyReview(next, baseline.origin);
  expect(reviewed.changed).toBe(1);
  const command = prepareVerifiedSupplyOpening(
    "business",
    uuid,
    scope,
    next.input,
    next.products,
    { scope, source: next.input },
  );
  expect(command.products).toEqual(next.products);
  expect(command.products[0]).toMatchObject({
    sku: "SAMPLE",
    openingQuantity: "208.125",
    unitCost: "0.300000",
    packageNetQuantity: "100",
  });
  expect(command.products[1]).toMatchObject({
    sku: "PIECE",
    openingQuantity: "2",
    unitCost: "10.000000",
  });
});
it("rejects obsolete physical confirmation, a different operator, and a mismatched preview even when all quantities are zero", () => {
  const zero = recountSupply(
    recountSupply(source, "SAMPLE", "0", "").input,
    "PIECE",
    "0",
    "",
  );
  for (const confirmation of [
    undefined,
    { scope, source },
    { scope: "different", source: zero.input },
  ])
    expect(() =>
      prepareVerifiedSupplyOpening(
        "business",
        uuid,
        scope,
        zero.input,
        zero.products,
        confirmation,
      ),
    ).toThrow();
  expect(() =>
    prepareVerifiedSupplyOpening(
      "business",
      uuid,
      scope,
      zero.input,
      previewSupplyOpening(source).products,
      { scope, source: zero.input },
    ),
  ).toThrow();
  expect(
    prepareVerifiedSupplyOpening(
      "business",
      uuid,
      scope,
      zero.input,
      zero.products,
      { scope, source: zero.input },
    ).products,
  ).toEqual(zero.products);
});
