import { describe, it, expect, vi } from "vitest";
import {
  parseOwnBookings,
  cancelOwnBooking,
  readOwnResult,
} from "./customer-panel.js";
const row = {
  id: "a",
  businessId: "b",
  status: "CONFIRMED",
  startsAt: "2099-01-01T10:00:00.000Z",
  endsAt: "2099-01-01T11:00:00.000Z",
  updatedAt: "2026-12-09T10:00:00.000Z",
  price: "100",
  currency: "TRY",
  business: { name: "Salon", timezone: "Europe/Istanbul" },
  service: { name: "Care" },
  location: null,
};
const raw = { actorId: "u", items: [row], nextCursor: null };
describe("own customer records", () => {
  it("rejects another actor, duplicate ids and invalid cursors", () => {
    expect(parseOwnBookings(raw, "u").items[0]?.id).toBe("a");
    expect(() => parseOwnBookings(raw, "other")).toThrow();
    expect(() =>
      parseOwnBookings({ ...raw, items: [row, row] }, "u"),
    ).toThrow();
    expect(() => parseOwnBookings({ ...raw, nextCursor: "a" }, "u")).toThrow();
  });
  it("sends revision-bound cancellation and verifies exact receipt", async () => {
    const b = parseOwnBookings(raw, "u").items[0]!;
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        actorId: "u",
        businessId: "b",
        appointmentId: "a",
        status: "CANCELLED",
      })
      .mockResolvedValueOnce({
        actorId: "other",
        businessId: "b",
        appointmentId: "a",
        status: "CANCELLED",
      });
    await expect(
      cancelOwnBooking({ request }, "u", b),
    ).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledWith(
      "/mvp/v1/customer/businesses/b/appointments/a/cancel",
      "POST",
      { expectedStatus: "CONFIRMED", expectedUpdatedAt: row.updatedAt },
    );
    await expect(cancelOwnBooking({ request }, "u", b)).rejects.toThrow(
      "receipt",
    );
  });
  it("rejects a foreign result even when the outer scope matches", async () => {
    const b = {
      ...parseOwnBookings(raw, "u").items[0]!,
      status: "COMPLETED" as const,
    };
    const request = vi.fn().mockResolvedValue({
      actorId: "u",
      businessId: "b",
      appointmentId: "a",
      result: {
        id: "r",
        businessId: "other",
        appointmentId: "a",
        summary: "Care",
        createdAt: row.updatedAt,
        satisfaction: null,
      },
    });
    await expect(readOwnResult({ request }, "u", b)).rejects.toThrow("scope");
  });
});
