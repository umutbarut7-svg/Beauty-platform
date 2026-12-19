import { expect, it } from "vitest";
import {
  expertColumns,
  appointmentTimeline,
  visitMinutes,
  agendaCounts,
  filterAgenda,
  shiftAgendaDay,
  agendaTimeScale,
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

it("includes authorized roster members without visits and keeps legacy visits separate", () => {
  const roster = [
    { id: "a", name: "Deniz" },
    { id: "b", name: "Deniz" },
  ];
  const row = {
    id: "x",
    expertId: "a",
    staffName: "Deniz",
    startsAt: "2026-12-16T07:00:00Z",
  };
  const cols = expertColumns([row, { ...row, id: "y", expertId: "c" }], roster);
  expect(cols.map((c) => [c.id, c.items.map((x) => x.id)])).toEqual([
    ["staff:a", ["x"]],
    ["staff:b", []],
    ["staff:c", ["y"]],
  ]);
});

it("counts and filters actual statuses, retaining cancelled and no-show separately from ongoing visits", () => {
  const statuses = [
    "PENDING",
    "CONFIRMED",
    "CHECKED_IN",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
    "NO_SHOW",
  ] as const;
  const visits = statuses.map((status, id) => ({ status, id }));
  expect(agendaCounts(visits)).toEqual({
    all: 7,
    upcoming: 2,
    active: 2,
    completed: 1,
    closed: 2,
  });
  expect(filterAgenda(visits, "closed").map((v) => v.status)).toEqual([
    "CANCELLED",
    "NO_SHOW",
  ]);
  expect(filterAgenda(visits, "all")).toEqual(visits);
  expect(filterAgenda(visits, "active").map((v) => v.id)).toEqual([2, 3]);
});

it("moves calendar dates across month, year and DST boundaries without using elapsed hours", () => {
  expect(shiftAgendaDay("2026-12-31", 1)).toBe("2027-01-01");
  expect(shiftAgendaDay("2026-03-29", -1)).toBe("2026-03-28");
  expect(shiftAgendaDay("2024-03-01", -1)).toBe("2024-02-29");
  expect(() => shiftAgendaDay("2026-02-30", 1)).toThrow();
});

it("lays out proportional real visit durations and gaps, falling back for overlaps and short visits", () => {
  const a = {
    id: "a",
    startsAt: "2026-12-16T11:00:00Z",
    endsAt: "2026-12-16T12:30:00Z",
  };
  const b = {
    id: "b",
    startsAt: "2026-12-16T13:00:00Z",
    endsAt: "2026-12-16T13:45:00Z",
  };
  const scale = agendaTimeScale([b, a], "Europe/Istanbul")!;
  expect(scale.ticks.map((t) => t.label)).toEqual([
    "14:00",
    "15:00",
    "16:00",
    "17:00",
  ]);
  expect(scale.visits.map((v) => [v.from, v.duration])).toEqual([
    [0, 90],
    [120, 45],
  ]);
  expect(
    agendaTimeScale([a, { ...b, startsAt: a.startsAt }], "Europe/Istanbul"),
  ).toBeNull();
  expect(
    agendaTimeScale(
      [{ ...a, endsAt: "2026-12-16T11:15:00Z" }],
      "Europe/Istanbul",
    ),
  ).toBeNull();
});
