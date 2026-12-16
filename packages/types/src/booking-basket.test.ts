import { expect, it } from "vitest";
import { total, productSelection, serviceAmount } from "./booking-basket.js";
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
it("blocks invalid pasted counts and amounts beyond the booking limit", () => {
  expect(serviceAmount("2.05", "50")).toBe("102.50");
  expect(serviceAmount("0.01", "999")).toBe("9.99");
  for (const raw of ["", "0", "01", "1000", "1.2", "-5", " 2", "1e2"])
    expect(serviceAmount("2", raw)).toBeNull();
  expect(serviceAmount("9999999999.99", "2")).toBeNull();
});
