import { expect, it } from "vitest";
import {
  expertColumns,
  appointmentTimeline,
  visitMinutes,
} from "./expert-columns.js";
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

it("aligns simultaneous starts, keeps repeated staff slots and measures actual elapsed minutes", () => {
  const base = {
    id: "1",
    expertId: "a",
    staffName: "A",
    startsAt: "2026-12-17T06:00:00Z",
    endsAt: "2026-12-17T07:05:00Z",
  };
  const columns = expertColumns([
    base,
    { ...base, id: "2", expertId: "b" },
    { ...base, id: "3" },
    { ...base, id: "4", expertId: "b", startsAt: "2026-12-17T06:15:00Z" },
  ]);
  const rows = appointmentTimeline(columns, "Europe/Istanbul");
  expect(rows.map((r) => r.label)).toEqual(["09:00", "09:15"]);
  expect(rows[0]?.cells.map((c) => c.items.map((x) => x.id))).toEqual([
    ["1", "3"],
    ["2"],
  ]);
  expect(rows[1]?.cells[0]?.column).toBe(1);
  expect(visitMinutes(base)).toBe(65);
  const fallback = {
    ...base,
    startsAt: "2026-10-25T00:30:00Z",
    endsAt: "2026-10-25T01:30:00Z",
  };
  const repeated = appointmentTimeline(
    expertColumns([
      fallback,
      {
        ...fallback,
        id: "5",
        startsAt: fallback.endsAt,
        endsAt: "2026-10-25T02:30:00Z",
      },
    ]),
    "Europe/Berlin",
  );
  expect(repeated.map((r) => r.label)).toEqual(["02:30", "02:30"]);
  expect(visitMinutes(fallback)).toBe(60);
});
