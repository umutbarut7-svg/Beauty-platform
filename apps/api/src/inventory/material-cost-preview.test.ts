import { expect, it } from "vitest";
import { materialCostPreview } from "./material-cost-preview.js";

const line = {
  movementId: "m1",
  productId: "p1",
  quantity: "45",
  unitCost: "0.20",
  costCurrency: "TRY",
};
it("uses exact original costs for all products, with signed delta and zero usage", () => {
  const other = {
    ...line,
    movementId: "m2",
    productId: "p2",
    quantity: "2",
    unitCost: "2.5",
  };
  expect(
    materialCostPreview(
      "TRY",
      2,
      [line, other],
      [{ movementId: "m1", after: "40" }],
    ),
  ).toEqual({
    status: "AVAILABLE",
    currency: "TRY",
    minorUnit: 2,
    products: [
      { productId: "p1", beforeMinor: "900", afterMinor: "800" },
      { productId: "p2", beforeMinor: "500", afterMinor: "500" },
    ],
    beforeMinor: "1400",
    afterMinor: "1300",
    deltaMinor: "-100",
  });
  expect(
    materialCostPreview("TRY", 2, [line], [{ movementId: "m1", after: "0" }]),
  ).toMatchObject({ beforeMinor: "900", afterMinor: "0", deltaMinor: "-900" });
});
it("rounds the total once and allocates cumulative shares without losing a minor unit", () => {
  const tiny = { ...line, quantity: "1", unitCost: "0.005" };
  const same = { ...tiny, movementId: "m2", productId: "p2" };
  expect(
    materialCostPreview(
      "TRY",
      2,
      [same, tiny],
      [{ movementId: "m1", after: "2" }],
    ),
  ).toMatchObject({
    products: [
      { productId: "p1", beforeMinor: "1", afterMinor: "1" },
      { productId: "p2", beforeMinor: "0", afterMinor: "1" },
    ],
    beforeMinor: "1",
    afterMinor: "2",
    deltaMinor: "1",
  });
  expect(
    materialCostPreview(
      "JPY",
      0,
      [{ ...line, costCurrency: "JPY", unitCost: "1.5", quantity: "1" }],
      [{ movementId: "m1", after: "2" }],
    ),
  ).toMatchObject({ beforeMinor: "2", afterMinor: "3" });
});
it("refuses missing, mixed, unknown, negative or invalid costs and refuses fabricated changes", () => {
  const change = [{ movementId: "m1", after: "40" }];
  for (const bad of [
    { ...line, unitCost: null },
    { ...line, costCurrency: "USD" },
    { ...line, unitCost: "-1" },
    { ...line, unitCost: "1.0000001" },
  ])
    expect(materialCostPreview("TRY", 2, [bad], change)).toEqual({
      status: "UNAVAILABLE",
    });
  expect(materialCostPreview("TRY", null, [line], change)).toEqual({
    status: "UNAVAILABLE",
  });
  expect(materialCostPreview("TRY", 7, [line], change)).toEqual({
    status: "UNAVAILABLE",
  });
  expect(
    materialCostPreview(
      "TRY",
      2,
      [line],
      [{ movementId: "unknown", after: "1" }],
    ),
  ).toEqual({ status: "UNAVAILABLE" });
  const zero = {
    ...line,
    movementId: "m2",
    productId: "p2",
    quantity: "0",
    unitCost: null,
    costCurrency: null,
  };
  expect(materialCostPreview("TRY", 2, [line, zero], change)).toMatchObject({
    status: "AVAILABLE",
    beforeMinor: "900",
  });
  expect(
    materialCostPreview(
      "TRY",
      2,
      [line, zero],
      [{ movementId: "m2", after: "1" }],
    ),
  ).toEqual({ status: "UNAVAILABLE" });
});
