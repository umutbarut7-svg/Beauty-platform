import { describe, expect, it, vi } from "vitest";
import {
  parseAppointmentDay,
  readAppointmentDay,
  readAppointmentHistory,
  changeAppointmentStatus,
} from "./business-appointments.js";
const row = {
  id: "appt",
  businessId: "a",
  businessCustomerId: null,
  status: "CONFIRMED",
  startsAt: "2026-12-09T21:30:00.000Z",
  endsAt: "2026-12-09T22:00:00.000Z",
  updatedAt: "2026-12-08T10:00:00.000Z",
  price: "250",
  currency: "TRY",
  service: { name: "Hizmet" },
  location: null,
  staff: null,
  businessCustomer: null,
};
const day = {
  businessId: "a",
  day: "2026-12-10",
  timezone: "Europe/Istanbul",
  items: [row],
  nextCursor: null,
};
describe("business appointment operations", () => {
  it("uses business-local day and rejects foreign rows", () => {
    expect(
      parseAppointmentDay(day, "a", day.day, day.timezone).items[0]?.id,
    ).toBe("appt");
    expect(() =>
      parseAppointmentDay(
        { ...day, day: "2026-12-09" },
        "a",
        "2026-12-09",
        day.timezone,
      ),
    ).toThrow("day scope");
    expect(() =>
      parseAppointmentDay(
        { ...day, items: [{ ...row, businessId: "b" }] },
        "a",
        day.day,
        day.timezone,
      ),
    ).toThrow("scope");
  });
  it("requests a scoped day and rejects repeated pagination", async () => {
    const request = vi.fn().mockResolvedValue(day);
    await readAppointmentDay({ request }, "a", day.day, day.timezone);
    await expect(
      readAppointmentDay({ request }, "a", day.day, day.timezone, "appt"),
    ).rejects.toThrow("scope");
    expect(request.mock.calls[0]).toEqual([
      "/businesses/a/appointments/day?day=2026-12-10",
    ]);
  });
  it("sends exactly the approved status and observed revision, never an invalid transition", async () => {
    const item = parseAppointmentDay(day, "a", day.day, day.timezone).items[0]!;
    const request = vi.fn().mockResolvedValue({
      ...row,
      status: "CHECKED_IN",
      updatedAt: "2026-12-09T10:00:00.000Z",
    });
    await expect(
      changeAppointmentStatus({ request }, "a", item, "COMPLETED", ""),
    ).rejects.toThrow();
    await expect(
      changeAppointmentStatus({ request }, "a", item, "CANCELLED", ""),
    ).rejects.toThrow();
    await changeAppointmentStatus({ request }, "a", item, "CHECKED_IN", "");
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/appointments/appt/status",
      "PATCH",
      {
        status: "CHECKED_IN",
        expectedStatus: "CONFIRMED",
        expectedUpdatedAt: row.updatedAt,
      },
    );
  });
  it("rejects foreign status history", async () => {
    const request = vi.fn().mockResolvedValue([
      {
        id: "history",
        businessId: "a",
        appointmentId: "foreign",
        fromStatus: "PENDING",
        toStatus: "CONFIRMED",
        changedAt: row.updatedAt,
        reason: null,
      },
    ]);
    await expect(
      readAppointmentHistory({ request }, "a", "appt"),
    ).rejects.toThrow("scope");
  });
});
