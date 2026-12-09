import { describe, it, expect, vi } from "vitest";
import {
  readRescheduleSlots,
  confirmReschedule,
  type DayAppointment,
} from "./business-appointments.js";
const item: DayAppointment = {
  id: "a",
  businessId: "b",
  status: "CONFIRMED",
  startsAt: "2099-01-01T10:00:00.000Z",
  endsAt: "2099-01-01T11:00:00.000Z",
  updatedAt: "2026-12-09T10:00:00.000Z",
  price: "100",
  currency: "TRY",
  customerName: "Ada",
  staffName: "Staff",
  locationName: "Salon",
  serviceName: "Care",
};
const slot = {
  startsAt: "2099-01-02T10:00:00.000Z",
  endsAt: "2099-01-02T11:00:00.000Z",
};
describe("confirmed rescheduling", () => {
  it("requires current scoped options and matching duration", async () => {
    const receipt = {
      businessId: "b",
      appointmentId: "a",
      day: "2099-01-02",
      timezone: "Europe/Istanbul",
      expectedUpdatedAt: item.updatedAt,
      expectedStatus: item.status,
      slots: [slot],
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce({ ...receipt, expectedUpdatedAt: "other" });
    await expect(
      readRescheduleSlots(
        { request },
        "b",
        item,
        "2099-01-02",
        "Europe/Istanbul",
      ),
    ).resolves.toEqual([slot]);
    await expect(
      readRescheduleSlots(
        { request },
        "b",
        item,
        "2099-01-02",
        "Europe/Istanbul",
      ),
    ).rejects.toThrow("stale");
  });
  it("requires agreement and exact receipt before success", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ...item,
        ...slot,
        updatedAt: "2026-12-09T10:00:00.001Z",
      })
      .mockResolvedValueOnce({ ...item, ...slot, businessId: "other" });
    await expect(
      confirmReschedule({ request }, "b", item, slot, false),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await expect(
      confirmReschedule({ request }, "b", item, slot, true),
    ).resolves.toBeUndefined();
    await expect(
      confirmReschedule({ request }, "b", item, slot, true),
    ).rejects.toThrow("receipt");
  });
});
