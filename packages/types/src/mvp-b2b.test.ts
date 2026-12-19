import { b2bCatalogSearchParams } from "./mvp-b2b.js";
import { describe, expect, it } from "vitest";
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

describe("B2B katalog filtreleri", () => {
  it("ürün aramasını ve birimi tedarikçi ile ürün sayfalarında korur", () => {
    const filter = {
      query: "  Mor şampuan ",
      mode: "product" as const,
      unit: "ML" as const,
    };
    expect(
      Object.fromEntries(
        b2bCatalogSearchParams(filter, "suppliers", "supplier-next"),
      ),
    ).toEqual({
      productQuery: "Mor şampuan",
      productUnit: "ML",
      after: "supplier-next",
    });
    expect(
      Object.fromEntries(
        b2bCatalogSearchParams(filter, "products", "product-next"),
      ),
    ).toEqual({
      productQuery: "Mor şampuan",
      productUnit: "ML",
      after: "product-next",
    });
  });
  it("tedarikçi adını ürün sorgusuna taşımaz", () => {
    const filter = { query: " Örnek Tedarik ", mode: "supplier" as const };
    expect(b2bCatalogSearchParams(filter, "suppliers").get("query")).toBe(
      "Örnek Tedarik",
    );
    expect(b2bCatalogSearchParams(filter, "products").toString()).toBe("");
  });
  it("stok birimi ürün adı boş olsa da korunur", () => {
    expect(
      b2bCatalogSearchParams(
        { query: " ", mode: "product", unit: "G" },
        "products",
      ).toString(),
    ).toBe("productUnit=G");
  });
});
