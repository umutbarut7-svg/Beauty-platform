import { expect, it } from "vitest";
import { total, productSelection } from "./booking-basket.js";
it("calculates exact mixed totals and never mixes currencies", () => {
  const p = {
    productId: "one",
    name: "Gold",
    price: "12.35",
    currency: "TRY",
    quantity: 3,
  };
  expect(total([{ price: "20.10", currency: "TRY" }, p], "TRY")).toBe("57.15");
  expect(() => total([p], "USD")).toThrow();
  expect(productSelection([{ ...p, cost: "private" }])).toEqual({
    requestedProducts: [p],
  });
  expect(() => productSelection([p, p])).toThrow();
});
