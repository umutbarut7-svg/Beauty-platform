import { expect, it } from "vitest";
import { requestedDelivery } from "./sales-ticket.js";
it("only proposes a matching deliverable count and never writes stock", () => {
  const line = {
    productId: "p",
    name: "Care",
    quantity: 2,
    currency: "TRY",
    price: "12.30",
  };
  const quote = {
    productId: "p",
    label: "Care",
    revision: 2,
    stock: 2n,
    unitAmountMinor: "1230",
  };
  expect(requestedDelivery(line, [quote])).toEqual({ quantity: "2" });
  for (const change of [
    { productId: "other" },
    { stock: 1n },
    { label: "New" },
    { unitAmountMinor: "1231" },
  ])
    expect(
      requestedDelivery(line, [{ ...quote, ...change }]).quantity,
    ).toBeUndefined();
  expect(quote.stock).toBe(2n);
});

it("requires the frozen variant before proposing a mixed booking product delivery", () => {
  const line = {
    productId: "p",
    name: "Care",
    quantity: 1,
    currency: "TRY",
    price: "12.30",
    expectedVariant: "a".repeat(64),
    variantLabel: "T-01",
  };
  const quote = {
    productId: "p",
    label: "Care",
    revision: 2,
    stock: 2n,
    unitAmountMinor: "1230",
    variantKey: line.expectedVariant,
  };
  expect(requestedDelivery(line, [quote])).toEqual({ quantity: "1" });
  expect(
    requestedDelivery(line, [{ ...quote, variantKey: "b".repeat(64) }])
      .quantity,
  ).toBeUndefined();
});
