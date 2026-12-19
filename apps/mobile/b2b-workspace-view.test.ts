import { expect, it } from "vitest";
import { visibleB2BRecords } from "./b2b-workspace-view";

it("shows orders only when an order record exists, preserving historical cancellations", () => {
  const rows = [
    { id: "request", status: "REQUESTED", orderRecordedAt: null },
    { id: "offer", status: "QUOTED", orderRecordedAt: null },
    { id: "order", status: "QUOTED", orderRecordedAt: "2026-12-16T09:00:00Z" },
    {
      id: "cancelled",
      status: "CANCELLED",
      orderRecordedAt: "2026-12-15T09:00:00Z",
    },
  ];
  expect(visibleB2BRecords(rows, true).map((x) => x.id)).toEqual([
    "order",
    "cancelled",
  ]);
  expect(visibleB2BRecords(rows, false)).toEqual(rows);
});
