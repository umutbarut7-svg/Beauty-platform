import { describe, expect, it, vi } from "vitest";
import { salesTicket } from "@beauty-platform/types";
import {
  createSaleTicket,
  readSaleProducts,
  selectProduct,
  validateSelections,
} from "./sales-ticket";
const quote = {
  productId: "product",
  label: "Bakım ürünü",
  unitAmountMinor: "12550",
  revision: 3,
  stock: 2n,
};
const product = {
  id: "product",
  businessId: "a",
  name: quote.label,
  price: "125.50",
  currency: "TRY",
  revision: 3,
  stockQuantity: "2.000",
  unit: "UNIT",
  isActive: true,
};
describe("ticket product quotes", () => {
  it("selects only saleable tenant-owned stock with exact price and revision", async () => {
    const request = vi.fn().mockResolvedValue({
      items: [product, { ...product, id: "other", unit: "ML" }],
      nextCursor: null,
    });
    const result = await readSaleProducts({ request }, "a");
    expect(result.products).toEqual([quote]);
    expect(selectProduct(quote, "2")).toEqual({
      productId: "product",
      quantity: 2,
      expectedRevision: 3,
      expectedUnitAmountMinor: "12550",
    });
    expect(() => selectProduct(quote, "3")).toThrow();
  });
  it("rejects a cross-business product and duplicate product selections", async () => {
    const request = vi.fn().mockResolvedValue({
      items: [{ ...product, businessId: "b" }],
      nextCursor: null,
    });
    await expect(readSaleProducts({ request }, "a")).rejects.toThrow();
    const selection = selectProduct(quote, "1");
    expect(() => validateSelections([selection, selection], true)).toThrow();
    expect(() => validateSelections([], true)).toThrow();
  });
  it("submits quote guards and rejects a changed receipt without retry", async () => {
    const draft = {
      requestId: "retail-1",
      products: [selectProduct(quote, "1")],
    };
    const line = {
      position: 1,
      kind: "PRODUCT",
      referenceId: "product",
      label: quote.label,
      quantity: 1,
      returnedQuantity: 0,
      unitAmountMinor: "12551",
    };
    const request = vi.fn().mockResolvedValue({
      ticket: {
        id: "ticket",
        businessId: "a",
        appointmentId: null,
        currency: "TRY",
        retailRequestId: draft.requestId,
        lines: [line],
      },
    });
    await expect(
      createSaleTicket({ request }, "a", null, draft),
    ).rejects.toThrow("Ticket quote mismatch");
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/retail-tickets",
      "POST",
      { products: draft.products, currency: "TRY", requestId: draft.requestId },
    );
  });
});

it("links only the explicitly selected retail customer and verifies the receipt", async () => {
  const { searchSaleCustomers, createSaleTicket } =
    await import("./sales-ticket");
  const request = vi.fn().mockResolvedValueOnce({
    page: 1,
    pages: 1,
    items: [
      {
        id: "customer",
        businessId: "a",
        firstName: "Ada",
        lastName: "Test",
        archivedAt: null,
      },
    ],
  });
  expect(await searchSaleCustomers({ request }, "a", "Ada")).toEqual({
    items: [{ id: "customer", label: "Ada Test" }],
    nextPage: null,
  });
  request.mockResolvedValueOnce({
    page: 1,
    pages: 1,
    items: [{ id: "customer", businessId: "foreign" }],
  });
  await expect(searchSaleCustomers({ request }, "a", "Ada")).rejects.toThrow(
    "Invalid retail customer",
  );
  const draft = {
    requestId: "sale",
    businessCustomerId: "customer",
    products: [
      {
        productId: "product",
        quantity: 1,
        expectedRevision: 0,
        expectedUnitAmountMinor: "250",
      },
    ],
  };
  const ticket = {
    id: "ticket",
    businessId: "a",
    appointmentId: null,
    currency: "TRY",
    retailRequestId: "sale",
    businessCustomerId: "customer",
    lines: [
      {
        position: 1,
        kind: "PRODUCT",
        referenceId: "product",
        label: "Ürün",
        quantity: 1,
        returnedQuantity: 0,
        unitAmountMinor: "250",
      },
    ],
  };
  request.mockResolvedValueOnce({ ticket });
  await expect(
    createSaleTicket({ request }, "a", null, draft),
  ).resolves.toMatchObject({ id: "ticket" });
  expect(request).toHaveBeenLastCalledWith(
    "/businesses/a/financial/retail-tickets",
    "POST",
    {
      products: draft.products,
      currency: "TRY",
      requestId: "sale",
      businessCustomerId: "customer",
    },
  );
  request.mockResolvedValueOnce({
    ticket: { ...ticket, businessCustomerId: "other" },
  });
  await expect(createSaleTicket({ request }, "a", null, draft)).rejects.toThrow(
    "customer mismatch",
  );
  await expect(
    createSaleTicket({ request }, "a", "booking", draft),
  ).rejects.toThrow("Invalid retail customer scope");
});

it("revalidates the exact active CRM customer for a direct sale, never substitutes another", async () => {
  const { salesTicket: t } = await import("@beauty-platform/types");
  const customer = {
    id: "customer",
    businessId: "a",
    firstName: "Ada",
    lastName: "Test",
    archivedAt: null,
  };
  const request = vi.fn().mockResolvedValue({ customer });
  await expect(
    t.readSaleCustomer({ request }, "a", "customer"),
  ).resolves.toEqual({
    id: "customer",
    label: "Ada Test",
  });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/a/customers/customer",
  );
  for (const invalid of [
    { ...customer, businessId: "foreign" },
    { ...customer, id: "other" },
    { ...customer, archivedAt: "2026-12-19T00:00:00Z" },
    { ...customer, archivedAt: undefined },
  ]) {
    request.mockResolvedValueOnce({ customer: invalid });
    await expect(
      t.readSaleCustomer({ request }, "a", "customer"),
    ).rejects.toThrow("Invalid retail customer");
  }
  request.mockClear();
  await expect(
    t.readSaleCustomer({ request }, "a", "../other"),
  ).rejects.toThrow("Invalid retail customer scope");
  expect(request).not.toHaveBeenCalled();
});

describe("direct sale barcode", () => {
  const sku = "0012345678905";
  const response = { businessId: "a", sku, product: { ...product, sku } };
  it("reads the exact code beyond loaded pages and retains sale revision and price, without writing", async () => {
    const request = vi.fn().mockResolvedValue(response);
    expect(
      await salesTicket.readSaleProductBySku({ request }, "a", sku),
    ).toEqual({ status: "AVAILABLE", quote });
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/products/lookup?sku=" + sku,
    );
  });
  it("excludes inactive, unavailable, non-unit and non-TRY products", async () => {
    for (const modified of [
      { isActive: false },
      { stockQuantity: "0.000" },
      { price: "0.00" },
      { unit: "G" },
      { currency: "USD" },
    ]) {
      const request = vi
        .fn()
        .mockResolvedValue({
          ...response,
          product: { ...response.product, ...modified },
        });
      expect(
        await salesTicket.readSaleProductBySku({ request }, "a", sku),
      ).toEqual({ status: "UNAVAILABLE", productId: "product" });
    }
    const request = vi.fn().mockResolvedValue({ ...response, product: null });
    expect(
      await salesTicket.readSaleProductBySku({ request }, "a", sku),
    ).toEqual({ status: "NOT_FOUND" });
  });
  it("rejects wrong tenant or code and malformed or altered price quotes", async () => {
    for (const raw of [
      { ...response, businessId: "other" },
      { ...response, sku: "other" },
      { ...response, product: { ...response.product, businessId: "other" } },
      { ...response, product: { ...response.product, sku: "other" } },
      { ...response, product: { ...response.product, price: "NaN" } },
    ]) {
      await expect(
        salesTicket.readSaleProductBySku(
          { request: vi.fn().mockResolvedValue(raw) },
          "a",
          sku,
        ),
      ).rejects.toThrow();
    }
  });
  it("preserves other basket lines, does not increment repeated scans, requires review after quote changes", () => {
    const other = { ...quote, productId: "another" };
    const first = salesTicket.mergeSaleBarcodeQuote(
      [other],
      { another: "2" },
      quote,
    );
    expect(first).toEqual({
      products: [quote, other],
      counts: { another: "2", product: "1" },
      review: false,
    });
    expect(
      salesTicket.mergeSaleBarcodeQuote(first.products, first.counts, quote),
    ).toEqual(first);
    const changed = { ...quote, revision: 4, unitAmountMinor: "13000" };
    expect(
      salesTicket.mergeSaleBarcodeQuote(first.products, first.counts, changed),
    ).toEqual({
      products: [changed, other],
      counts: { another: "2", product: "" },
      review: true,
    });
  });
});
