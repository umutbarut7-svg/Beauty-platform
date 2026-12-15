import { expect, it } from "vitest";
import { expertColumns } from "./expert-columns.js";
import { stockPreview, parseProduct } from "./business-inventory.js";
it("keeps namesakes separate and sorts loaded appointments without mutating the page", () => {
  const later = {
    id: "a",
    staffName: "Deniz",
    expertId: "1",
    startsAt: "2026-12-16T11:00:00Z",
  };
  const rows = [
    later,
    { ...later, id: "b", expertId: "2" },
    { ...later, id: "c", startsAt: "2026-12-16T08:00:00Z" },
    { id: "d", staffName: null, startsAt: later.startsAt },
  ];
  expect(expertColumns(rows).map((col) => col.items.map((x) => x.id))).toEqual([
    ["c", "a"],
    ["b"],
    ["d"],
  ]);
  expect(rows[0]).toBe(later);
});
it("previews actual usage once against scoped stock and excludes planned quantities", () => {
  const product = parseProduct(
    {
      id: "prod",
      businessId: "salon",
      revision: 1,
      stockQuantity: "215",
      name: "Kaynak",
      brand: null,
      description: null,
      sku: "gold",
      price: "20",
      currency: "TRY",
      unit: "UNIT",
      isActive: true,
      isPublic: false,
      lowStockThreshold: "180",
    },
    "salon",
  );
  const actual = { direction: "OUT" as const, quantity: "45" };
  expect(stockPreview("salon", product, actual, "adet")).toBe(
    "215 − 45 = 170 adet",
  );
  expect(stockPreview("other", product, actual, "adet")).not.toContain("170");
  expect(product.stockQuantity).toBe("215");
});
