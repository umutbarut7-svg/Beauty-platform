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
  it("keeps an explicit consultation request scoped to the visit without decoding other notes", () => {
    const parse = (item: unknown) =>
      parseAppointmentDay({ ...day, items: [item] }, "a", day.day, day.timezone)
        .items[0];
    expect(
      parse({
        ...row,
        requestsExpertConsultation: true,
        customerNote: "private",
      }),
    ).toMatchObject({ requestsExpertConsultation: true });
    expect(parse({ ...row, customerNote: "private" })).not.toHaveProperty(
      "customerNote",
    );
    expect(() =>
      parse({ ...row, requestsExpertConsultation: "true" }),
    ).toThrow();
    expect(() =>
      parse({
        ...row,
        businessId: "foreign",
        requestsExpertConsultation: true,
      }),
    ).toThrow();
  });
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
    await expect(
      changeAppointmentStatus({ request }, "a", item, "CHECKED_IN", ""),
    ).resolves.toEqual({
      status: "CHECKED_IN",
      updatedAt: "2026-12-09T10:00:00.000Z",
    });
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

it("requires a reason for no-show and rejects mismatched status receipts", async () => {
  const item = parseAppointmentDay(day, "a", day.day, day.timezone).items[0]!;
  const request = vi
    .fn()
    .mockResolvedValue({ ...row, id: "other", status: "NO_SHOW" });
  await expect(
    changeAppointmentStatus({ request }, "a", item, "NO_SHOW", ""),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  await expect(
    changeAppointmentStatus(
      { request },
      "a",
      item,
      "NO_SHOW",
      "Müşteri gelmedi",
    ),
  ).rejects.toThrow("receipt mismatch");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/a/appointments/appt/status",
    "PATCH",
    {
      status: "NO_SHOW",
      expectedStatus: "CONFIRMED",
      expectedUpdatedAt: row.updatedAt,
      reason: "Müşteri gelmedi",
    },
  );
});
