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
