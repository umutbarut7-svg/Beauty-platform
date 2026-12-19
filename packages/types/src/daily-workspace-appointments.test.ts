import { expect, it, vi } from "vitest";
import { readWorkspaceDay } from "./daily-workspace.js";
it("uses only scoped day rows for totals, remaining visits and direct visit entry", async () => {
  const base = {
    businessId: "salon",
    businessCustomerId: "customer",
    status: "CONFIRMED",
    startsAt: "2026-12-16T11:00:00.000Z",
    endsAt: "2026-12-16T12:30:00.000Z",
    updatedAt: "2026-12-15T11:00:00.000Z",
    price: "200",
    currency: "TRY",
    service: { name: "Balyaj" },
    location: { id: "place", name: "Salon" },
    staff: { id: "expert", displayName: "Umut" },
    businessCustomer: { firstName: "Müşteri", lastName: null },
  };
  const request = vi.fn().mockResolvedValue({
    businessId: "salon",
    day: "2026-12-16",
    timezone: "Europe/Istanbul",
    items: [
      { ...base, id: "visit" },
      { ...base, id: "completed", status: "COMPLETED" },
      { ...base, id: "cancelled", status: "CANCELLED" },
    ],
    nextCursor: null,
  });
  const data = await readWorkspaceDay(
    { request },
    { id: "salon", timezone: "Europe/Istanbul", canManageAppointments: true },
    "BUSINESS_OWNER",
    new Date("2026-12-16T10:00:00.000Z"),
  );
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/salon/appointments/day?day=2026-12-16",
  );
  expect(data.calendar?.counts).toEqual({
    all: 3,
    upcoming: 1,
    active: 0,
    completed: 1,
    closed: 1,
  });
  expect(data.calendar?.remaining).toBe(1);
  expect(data.calendar?.items[0]?.appointment).toMatchObject({
    id: "visit",
    businessId: "salon",
    businessCustomerId: "customer",
    updatedAt: base.updatedAt,
  });
  expect(data.money).toBeUndefined();
  expect(data.stock).toBeUndefined();
});
