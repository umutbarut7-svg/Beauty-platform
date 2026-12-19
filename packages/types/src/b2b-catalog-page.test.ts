import { it, expect } from "vitest";
import {
  validateCatalogPage,
  type B2BSupplier,
  type B2BProduct,
} from "./mvp-b2b.js";
const supplier: B2BSupplier = {
  id: "s1",
  name: "Test",
  supplierProfile: { kind: "BRAND", description: "" },
  isVerified: true,
};
const product: B2BProduct = {
  id: "p1",
  name: "Bakım",
  price: "95.00",
  currency: "TRY",
  brand: null,
  description: null,
  sku: "TEST",
  unit: "UNIT",
};
it("keeps malformed supplier responses out of both catalogs", () => {
  for (const page of [
    [],
    { items: [null], nextCursor: null },
    { items: [{ ...supplier, supplierProfile: null }], nextCursor: null },
    { items: [supplier, supplier], nextCursor: null },
    { items: [supplier], nextCursor: "s1" },
  ]) {
    expect(() =>
      validateCatalogPage(
        page as { items: B2BSupplier[]; nextCursor: string | null },
        "suppliers",
      ),
    ).toThrow();
  }
});
it("accepts the last row cursor only on full pages and rejects a repeated boundary", () => {
  const items = Array.from({ length: 50 }, (_, i) => ({
    ...supplier,
    id: "s" + i,
  }));
  expect(() =>
    validateCatalogPage({ items, nextCursor: "s49" }, "suppliers"),
  ).not.toThrow();
  expect(() =>
    validateCatalogPage({ items, nextCursor: "s48" }, "suppliers"),
  ).toThrow();
  expect(() =>
    validateCatalogPage(
      { items: [supplier], nextCursor: null },
      "suppliers",
      "s1",
    ),
  ).toThrow();
});
it("preserves empty and valid product results and rejects invalid display fields", () => {
  expect(() =>
    validateCatalogPage<B2BProduct>(
      { items: [], nextCursor: null },
      "products",
    ),
  ).not.toThrow();
  expect(() =>
    validateCatalogPage({ items: [product], nextCursor: null }, "products"),
  ).not.toThrow();
  for (const price of ["", "-2", "NaN"])
    expect(() =>
      validateCatalogPage(
        { items: [{ ...product, price }], nextCursor: null },
        "products",
      ),
    ).toThrow();
});
