import { describe, it, expect, vi } from "vitest";
import {
  prepareProductImport,
  postProductImport,
} from "./business-inventory.js";
import { parseProductRows } from "./product-import.js";
const key = "12345678-1234-4123-8123-123456789abc";
const row = "sku-1\tŞampuan\tMarka\t125,50\tTRY\tML\t2,125";
describe("shared confirmed product import", () => {
  it("preserves decimal strings and rejects duplicates and fractional UNIT", () => {
    expect(parseProductRows(row)).toEqual([
      {
        sku: "SKU-1",
        name: "Şampuan",
        brand: "Marka",
        price: "125.50",
        currency: "TRY",
        unit: "ML",
        lowStockThreshold: "2.125",
      },
    ]);
    expect(() => parseProductRows(row + "\n" + row.toUpperCase())).toThrow();
    expect(() => parseProductRows(row.replace("ML", "UNIT"))).toThrow();
    expect(() => parseProductRows(Array(51).fill(row).join("\n"))).toThrow();
  });
  it("replays exact command and rejects mismatched scope, SKU and duplicate IDs", async () => {
    const command = prepareProductImport(
      "a",
      key,
      row + "\n" + row.replace("sku-1", "sku-2"),
    );
    const receipt = {
      businessId: "a",
      idempotencyKey: command.idempotencyKey,
      items: [
        { id: "p1", sku: "SKU-1" },
        { id: "p2", sku: "SKU-2" },
      ],
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce({
        ...receipt,
        items: [
          { id: "p1", sku: "SKU-1" },
          { id: "p1", sku: "SKU-2" },
        ],
      })
      .mockResolvedValueOnce({
        ...receipt,
        items: [
          { id: "p1", sku: "OTHER" },
          { id: "p2", sku: "SKU-2" },
        ],
      });
    await expect(postProductImport({ request }, "a", command)).resolves.toEqual(
      receipt.items,
    );
    await expect(postProductImport({ request }, "a", command)).resolves.toEqual(
      receipt.items,
    );
    expect(request.mock.calls[0]).toEqual(request.mock.calls[1]);
    await expect(postProductImport({ request }, "a", command)).rejects.toThrow(
      "Duplicate",
    );
    await expect(postProductImport({ request }, "a", command)).rejects.toThrow(
      "item mismatch",
    );
    await expect(postProductImport({ request }, "b", command)).rejects.toThrow(
      "scope",
    );
  });
});
