import {
  expertConsultationFields,
  EXPERT_CONSULTATION_NOTE,
} from "./appointment-consultation.js";
import { describe, it, expect, vi } from "vitest";
import {
  parseOwnBookings,
  rateStaff,
  cancelOwnBooking,
  readOwnResult,
} from "./customer-panel.js";
import { parsePassportPage } from "./passport-page.js";
import {
  historicalBookingTarget,
  readPublishedBooking,
} from "./published-share-service.js";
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
  it("projects only the explicit consultation request, not a private note or AI data", () => {
    expect(expertConsultationFields(EXPERT_CONSULTATION_NOTE)).toEqual({
      requestsExpertConsultation: true,
    });
    expect(expertConsultationFields("private information")).toEqual({});
    const item = parseOwnBookings(
      {
        ...raw,
        items: [
          { ...row, requestsExpertConsultation: true, customerNote: "private" },
        ],
      },
      "u",
    ).items[0];
    expect(item?.requestsExpertConsultation).toBe(true);
    expect(item).not.toHaveProperty("customerNote");
    expect(() =>
      parseOwnBookings(
        { ...raw, items: [{ ...row, requestsExpertConsultation: "true" }] },
        "u",
      ),
    ).toThrow();
    expect(parseOwnBookings(raw, "u").items[0]).not.toHaveProperty(
      "requestsExpertConsultation",
    );
  });
  it("rejects another actor, duplicate ids and invalid cursors", () => {
    expect(parseOwnBookings(raw, "u").items[0]?.id).toBe("a");
    expect(() => parseOwnBookings(raw, "other")).toThrow();
    expect(() =>
      parseOwnBookings({ ...raw, items: [row, row] }, "u"),
    ).toThrow();
    expect(() => parseOwnBookings({ ...raw, nextCursor: "a" }, "u")).toThrow();
  });
  it("reuses exact completed service and specialist IDs from owned history and Passport", async () => {
    const historical = { serviceId: "care", staffId: "expert" };
    const items = parseOwnBookings(
      { ...raw, items: [{ ...row, status: "COMPLETED", ...historical }] },
      "u",
    ).items;
    const target = {
      businessId: "b",
      serviceId: "care",
      professionalId: "expert",
    };
    expect(historicalBookingTarget("b", items[0])).toEqual(target);
    expect(
      historicalBookingTarget(
        "b",
        parseOwnBookings({ ...raw, items: [{ ...row, ...historical }] }, "u")
          .items[0],
      ),
    ).toBeNull();
    const passport = parsePassportPage({
      nextCursor: null,
      items: [
        {
          id: "p",
          businessId: "b",
          appointmentId: "a",
          summary: "Care",
          createdAt: row.updatedAt,
          satisfaction: null,
          appointment: {
            ...historical,
            startsAt: row.startsAt,
            completedAt: null,
            service: row.service,
            business: row.business,
          },
        },
      ],
    });
    expect(
      historicalBookingTarget("b", passport.items[0]?.appointment),
    ).toEqual(target);
    const request = vi.fn().mockResolvedValue({
      business: { ...row.business, id: "b" },
      service: {
        id: "care",
        name: "Care",
        price: "100",
        currency: "TRY",
        durationMinutes: 30,
      },
      locations: [{ id: "branch", name: "Branch" }],
      professionals: [
        {
          id: "other",
          displayName: "Other",
          price: "100",
          durationMinutes: 30,
        },
      ],
    });
    await expect(readPublishedBooking({ request }, target)).resolves.toBeNull();
    expect(request).toHaveBeenCalledWith(
      "/discovery/shared-service?businessId=b&serviceId=care&professionalId=expert",
    );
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

it("binds one staff score to its completed visit and rejects mismatched receipts", async () => {
  const visit = parseOwnBookings(
    {
      ...raw,
      items: [
        {
          ...row,
          status: "COMPLETED",
          serviceId: "svc",
          staffId: "s",
          staffName: "Umut",
          staffScore: null,
        },
      ],
    },
    "u",
  ).items[0]!;
  const receipt = {
    appointmentId: "a",
    businessId: "b",
    staffId: "s",
    score: 4,
  };
  const request = vi.fn().mockResolvedValue(receipt);
  for (const invalid of [0, 6, 2.5])
    await expect(rateStaff({ request }, visit, invalid)).rejects.toThrow();
  await expect(
    rateStaff({ request }, { ...visit, status: "CANCELLED" }, 4),
  ).rejects.toThrow();
  await expect(
    rateStaff({ request }, { ...visit, staffScore: 3 }, 4),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  expect(await rateStaff({ request }, visit, 4)).toBe(4);
  expect(request).toHaveBeenCalledWith(
    "/mvp/v1/customer/businesses/b/appointments/a/staff-rating",
    "POST",
    { staffId: "s", score: 4 },
  );
  request.mockResolvedValue({ ...receipt, staffId: "wrong" });
  await expect(rateStaff({ request }, visit, 4)).rejects.toThrow();
});
