import { expect, it } from "vitest";
import { verifyB2BQuoteReceipt, type B2BQuote } from "./mvp-b2b.js";

it("requires the expected revision and an authorized side before showing a quote receipt", () => {
  const quote = {
    id: "quote-a",
    buyerBusinessId: "buyer",
    supplierBusinessId: "supplier",
    productId: "product",
    productName: "Şampuan",
    status: "QUOTED",
    revision: 1,
  } as const as B2BQuote;
  const expected = { id: "quote-a", status: "QUOTED", revision: 1 } as const;
  expect(verifyB2BQuoteReceipt(quote, "supplier", "SUPPLIER", expected)).toBe(
    quote,
  );
  expect(() =>
    verifyB2BQuoteReceipt(quote, "supplier", "BUYER", expected),
  ).toThrow();
  expect(() =>
    verifyB2BQuoteReceipt(quote, "buyer", "BUYER", {
      ...expected,
      revision: 2,
    }),
  ).toThrow();
  expect(() =>
    verifyB2BQuoteReceipt(quote, "buyer", "BUYER", {
      productId: "elsewhere",
      supplierBusinessId: "supplier",
    }),
  ).toThrow();
});
