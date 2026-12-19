import { describe, expect, it, vi } from "vitest";
import {
  parseProduct,
  stockLevel,
  summarizeStockMovements,
  readMovements,
  readRecentMovements,
  readProducts,
  editProduct,
  prepareStockMovement,
  postStockMovement,
} from "./business-inventory.js";
import { readCustomerNotes, reviseCustomerNote } from "./business-customers.js";
const product = {
  id: "p",
  businessId: "a",
  sku: "SKU",
  name: "Şampuan",
  brand: null,
  description: null,
  price: "125.50",
  currency: "TRY",
  unit: "ML",
  stockQuantity: "1.125",
  lowStockThreshold: "2",
  isActive: true,
  isPublic: false,
  revision: 2,
};
const movement = {
  id: "m",
  businessId: "a",
  productId: "p",
  direction: "OUT",
  quantity: "0.125",
  quantityAfter: "1.125",
  reason: "Hizmet",
  createdAt: "2026-12-09T10:00:00Z",
};
describe("shared scoped inventory and CRM notes", () => {
  it("retains exact decimal stock and rejects foreign products", () => {
    expect(parseProduct(product, "a").stockQuantity).toBe("1.125");
    expect(() => parseProduct(product, "b")).toThrow("scope");
    expect(() =>
      parseProduct({ ...product, stockQuantity: 1.125 }, "a"),
    ).toThrow();
  });
  it("preserves supplier visibility on scoped product reads", () => {
    expect(
      parseProduct({ ...product, b2bAvailable: true }, "a").b2bAvailable,
    ).toBe(true);
    expect(parseProduct(product, "a").b2bAvailable).toBeUndefined();
    expect(() =>
      parseProduct({ ...product, b2bAvailable: "true" }, "a"),
    ).toThrow("scope");
  });
  it("rejects repeated or malformed product cursors", async () => {
    const request = vi
      .fn()
      .mockResolvedValue({ items: [product], nextCursor: "p" });
    await expect(readProducts({ request }, "a")).rejects.toThrow("cursor");
    await expect(readProducts({ request }, "a", "../b")).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("checks tenant and product identity for every stock movement", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ items: [movement], nextCursor: null })
      .mockResolvedValueOnce({
        items: [{ ...movement, productId: "other" }],
        nextCursor: null,
      });
    await expect(readMovements({ request }, "a", "p")).resolves.toMatchObject({
      items: [{ quantity: "0.125" }],
    });
    await expect(readMovements({ request }, "a", "p")).rejects.toThrow("scope");
    expect(request.mock.calls[0]).toEqual([
      "/businesses/a/products/p/movements/page",
    ]);
  });
  it("loads a bounded scoped recent ledger without copying costs or invalid balances", async () => {
    const row = {
      ...movement,
      quantityBefore: "1.25",
      labelSource: "CAPTURED",
      product: { id: "p", name: "Şampuan", sku: "SKU", unit: "ML" },
      unitCost: "123",
      costCurrency: "TRY",
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce({ businessId: "a", items: [row] })
      .mockResolvedValueOnce({ businessId: "b", items: [row] })
      .mockResolvedValueOnce({
        businessId: "a",
        items: [{ ...row, quantityBefore: "1" }],
      })
      .mockResolvedValueOnce({ businessId: "a", items: [row, row] })
      .mockResolvedValueOnce({
        businessId: "a",
        items: [{ ...row, product: { ...row.product, id: "foreign" } }],
      });
    const result = await readRecentMovements({ request }, "a");
    expect(result[0]).toMatchObject({
      product: { id: "p" },
      quantityBefore: "1.25",
      quantityAfter: "1.125",
    });
    expect(JSON.stringify(result)).not.toMatch(/unitCost|costCurrency/);
    for (let i = 0; i < 4; i++)
      await expect(readRecentMovements({ request }, "a")).rejects.toThrow();
    expect(request.mock.calls[0]).toEqual([
      "/businesses/a/products/movements/recent",
    ]);
  });
  it("rejects foreign customer notes", async () => {
    const n = {
      id: "n",
      businessId: "a",
      customerId: "c",
      content: "Not",
      createdAt: movement.createdAt,
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce([n])
      .mockResolvedValueOnce([{ ...n, customerId: "other" }]);
    await expect(
      readCustomerNotes({ request }, "a", "c"),
    ).resolves.toMatchObject([{ id: "n" }]);
    await expect(readCustomerNotes({ request }, "a", "c")).rejects.toThrow(
      "scope",
    );
  });
});

describe("confirmed scoped edits", () => {
  it("sends changes to B2B visibility with the product revision", async () => {
    const request = vi.fn().mockResolvedValue({ id: product.id });
    await editProduct({ request }, "a", parseProduct(product, "a"), {
      name: product.name,
      price: product.price,
      lowStockThreshold: product.lowStockThreshold,
      isPublic: product.isPublic,
      isActive: product.isActive,
      b2bAvailable: true,
    });
    expect(request).toHaveBeenCalledWith(
      "/businesses/a/products/p",
      "PATCH",
      expect.objectContaining({
        expectedRevision: product.revision,
        b2bAvailable: true,
      }),
    );
  });
  it("sends only revision-guarded product fields and rejects mismatched receipt", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ id: "p" })
      .mockResolvedValueOnce({ id: "other" });
    const p = parseProduct(product, "a"),
      draft = {
        name: "New",
        price: "125,50",
        lowStockThreshold: "2",
        isPublic: false,
        isActive: true,
      };
    await expect(editProduct({ request }, "a", p, draft)).resolves.toEqual({
      id: "p",
    });
    expect(request.mock.calls[0]).toEqual([
      "/businesses/a/products/p",
      "PATCH",
      {
        expectedRevision: 2,
        name: "New",
        price: "125.50",
        lowStockThreshold: "2",
        isPublic: false,
        isActive: true,
      },
    ]);
    await expect(editProduct({ request }, "a", p, draft)).rejects.toThrow(
      "receipt",
    );
  });
  it("rejects fractional UNIT thresholds before writing", async () => {
    const request = vi.fn();
    const p = parseProduct({ ...product, unit: "UNIT" }, "a");
    await expect(
      editProduct({ request }, "a", p, {
        name: "New",
        price: "1",
        lowStockThreshold: "1.5",
        isPublic: false,
        isActive: true,
      }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("pins note revision and refuses foreign receipts or absent revisions", async () => {
    const note = { id: "n", content: "Old", updatedAt: movement.createdAt };
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        id: "n",
        businessId: "a",
        customerId: "c",
        content: "New",
        updatedAt: movement.createdAt,
      })
      .mockResolvedValueOnce({
        id: "n",
        businessId: "b",
        customerId: "c",
        content: "New",
        updatedAt: movement.createdAt,
      });
    await expect(
      reviseCustomerNote({ request }, "a", "c", note, " New "),
    ).resolves.toMatchObject({ content: "New" });
    expect(request.mock.calls[0]).toEqual([
      "/businesses/a/customers/c/notes/n/revision",
      "PATCH",
      {
        content: "New",
        expectedContent: "Old",
        expectedUpdatedAt: movement.createdAt,
      },
    ]);
    await expect(
      reviseCustomerNote({ request }, "a", "c", note, "New"),
    ).rejects.toThrow("receipt");
    await expect(
      reviseCustomerNote(
        { request },
        "a",
        "c",
        { ...note, updatedAt: null },
        "New",
      ),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("confirmed stock movements", () => {
  it("uses exact stock arithmetic and a stable revision key", () => {
    const p = parseProduct(product, "a");
    const d = { direction: "OUT" as const, quantity: "0,125", reason: " Use " };
    const command = prepareStockMovement("a", p, d);
    expect(command).toMatchObject({
      expectedAfter: "1.000",
      expectedRevision: 2,
      idempotencyKey: "web-stock:p:2",
    });
    expect(prepareStockMovement("a", p, d)).toEqual(command);
    expect(() => prepareStockMovement("b", p, d)).toThrow();
    expect(() =>
      prepareStockMovement("a", p, { ...d, quantity: "2" }),
    ).toThrow();
    expect(() =>
      prepareStockMovement(
        "a",
        parseProduct({ ...product, unit: "UNIT" }, "a"),
        d,
      ),
    ).toThrow();
  });
  it("validates receipt scope and exact post-movement balance", async () => {
    const command = prepareStockMovement("a", parseProduct(product, "a"), {
      direction: "OUT",
      quantity: "0.125",
      reason: "Use",
    });
    const receipt = {
      businessId: "a",
      productId: "p",
      movementId: "m",
      expectedRevision: 2,
      direction: "OUT",
      quantity: "0.125",
      reason: "Use",
      quantityAfter: "1",
      unit: "ML",
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce({ ...receipt, quantityAfter: "0.9" });
    await expect(postStockMovement({ request }, "a", command)).resolves.toEqual(
      { id: "m", quantityAfter: "1" },
    );
    expect(request).toHaveBeenCalledWith(
      "/businesses/a/products/p/movements",
      "POST",
      {
        expectedRevision: 2,
        idempotencyKey: "web-stock:p:2",
        direction: "OUT",
        quantity: "0.125",
        reason: "Use",
      },
    );
    await expect(postStockMovement({ request }, "a", command)).rejects.toThrow(
      "receipt",
    );
    await expect(postStockMovement({ request }, "b", command)).rejects.toThrow(
      "scope",
    );
  });
});

describe("shared inventory card quantities", () => {
  it("classifies active, depleted, critically low and inactive stock exactly", () => {
    const scoped = parseProduct(product, "a");
    expect(stockLevel(scoped)).toEqual({
      status: "low",
      restock: true,
      shortage: "0.875",
    });
    expect(
      stockLevel({ ...scoped, stockQuantity: "0", lowStockThreshold: "0" }),
    ).toEqual({ status: "empty", restock: true, shortage: "0" });
    expect(stockLevel({ ...scoped, stockQuantity: "2" })).toEqual({
      status: "low",
      restock: true,
      shortage: "0",
    });
    expect(
      stockLevel({
        ...scoped,
        stockQuantity: "1000000000000000.001",
        lowStockThreshold: "1000000000000000",
      }),
    ).toEqual({ status: "available", restock: false, shortage: "0" });
    expect(stockLevel({ ...scoped, isActive: false }).restock).toBe(false);
  });
  it("adds only loaded unique movements using exact quantities", () => {
    const rows = [
      {
        ...movement,
        id: "opening",
        direction: "IN" as const,
        quantity: "215",
        quantityAfter: "215",
      },
      {
        ...movement,
        id: "use",
        direction: "OUT" as const,
        quantity: "45",
        quantityAfter: "170",
      },
      {
        ...movement,
        id: "use",
        direction: "OUT" as const,
        quantity: "45",
        quantityAfter: "170",
      },
      {
        ...movement,
        id: "partial",
        direction: "OUT" as const,
        quantity: "0.125",
        quantityAfter: "169.875",
      },
    ];
    expect(summarizeStockMovements(rows)).toEqual({
      incoming: "215",
      outgoing: "45.125",
    });
    expect(summarizeStockMovements([])).toEqual({
      incoming: "0",
      outgoing: "0",
    });
  });
});

it("looks up the exact SKU across the tenant catalogue without losing leading zeros", async () => {
  const { readProductBySku } = await import("./business-inventory.js");
  const sku = "0123456789012";
  const item = { ...product, sku, isActive: false };
  const request = vi
    .fn()
    .mockResolvedValueOnce({ businessId: "a", sku, product: item })
    .mockResolvedValueOnce({ businessId: "a", sku, product: null });
  await expect(
    readProductBySku({ request }, "a", " " + sku + " "),
  ).resolves.toMatchObject({
    id: "p",
    sku,
    isActive: false,
  });
  await expect(readProductBySku({ request }, "a", sku)).resolves.toBeNull();
  expect(request.mock.calls).toEqual([
    ["/businesses/a/products/lookup?sku=" + sku],
    ["/businesses/a/products/lookup?sku=" + sku],
  ]);
  for (const invalid of [
    { businessId: "b", sku, product: null },
    { businessId: "a", sku: "other", product: null },
    { businessId: "a", sku, product: { ...item, businessId: "b" } },
    { businessId: "a", sku, product: { ...item, sku: "other" } },
  ]) {
    request.mockResolvedValueOnce(invalid);
    await expect(readProductBySku({ request }, "a", sku)).rejects.toThrow();
  }
  request.mockClear();
  await expect(readProductBySku({ request }, "a", "../x")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
