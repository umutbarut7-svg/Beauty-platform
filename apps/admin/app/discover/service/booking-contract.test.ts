import { describe, expect, it } from "vitest";
import {
  initialSharedBookingSelection,
  parseSharedQuote,
  parseSharedReceipt,
  sameSharedPrice,
} from "./booking-contract";
const target = {
  businessId: "salon",
  serviceId: "color",
  professionalId: "staff",
};
const published = {
  business: { id: "salon", name: "Salon", timezone: "UTC" },
  locations: [{ id: "location", name: "Salon" }],
  service: {
    id: "color",
    name: "Color",
    price: "100",
    currency: "TRY",
    durationMinutes: 60,
  },
  professionals: [
    { id: "staff", displayName: "Stylist", price: "120", durationMinutes: 90 },
  ],
};
const slot = {
  startsAt: "2030-01-07T10:00:00.000Z",
  endsAt: "2030-01-07T11:30:00.000Z",
  staffId: "staff",
};
const selection = { ...target, locationId: "location", date: "2030-01-07" };
const offer = {
  published,
  locationId: selection.locationId,
  date: selection.date,
  slots: [slot],
};
const receipt = {
  id: "booking",
  ...target,
  locationId: "location",
  startsAt: slot.startsAt,
  endsAt: slot.endsAt,
  price: "120",
  currency: "TRY",
  status: "PENDING",
};
describe("Web booking wire validation", () => {
  it("compares quoted decimal prices without floating point conversion", () => {
    expect(sameSharedPrice("1700.25", "1700.25")).toBe(true);
    expect(sameSharedPrice("1700", "1700.00")).toBe(true);
    expect(sameSharedPrice("0", "0.00")).toBe(true);
    expect(sameSharedPrice("1700.24", "1700.25")).toBe(false);
    expect(sameSharedPrice("-1", "-1")).toBe(false);
    expect(sameSharedPrice("1.001", "1.001")).toBe(false);
  });
  it("accepts only a current quote for the exact shared target", () => {
    expect(parseSharedQuote(offer, selection)?.slots).toEqual([slot]);
    for (const changed of [
      { businessId: "other" },
      { professionalId: "other" },
    ])
      expect(parseSharedQuote(offer, { ...selection, ...changed })).toBeNull();
  });
  it("rejects ambiguous, foreign and malformed availability", () => {
    for (const slots of [
      [slot, slot],
      [{ ...slot, staffId: "other" }],
      [{ ...slot, endsAt: slot.startsAt }],
      [{ ...slot, startsAt: "tomorrow" }],
    ])
      expect(parseSharedQuote({ ...offer, slots }, selection)).toBeNull();
    expect(parseSharedQuote({ ...offer, slots: [] }, selection)?.slots).toEqual(
      [],
    );
  });
  it("binds slots to the exact branch and local calendar day, including equivalent timestamps", () => {
    expect(
      parseSharedQuote({ ...offer, locationId: "other" }, selection),
    ).toBeNull();
    expect(
      parseSharedQuote({ ...offer, date: "2030-01-08" }, selection),
    ).toBeNull();
    expect(
      parseSharedQuote(
        { ...offer, published: { ...published, locations: [] } },
        selection,
      ),
    ).toBeNull();
    const evening = {
      ...slot,
      startsAt: "2030-01-06T22:30:00Z",
      endsAt: "2030-01-07T00:00:00Z",
    };
    const istanbul = {
      ...published,
      business: { ...published.business, timezone: "Europe/Istanbul" },
    };
    expect(
      parseSharedQuote({ ...offer, slots: [evening] }, selection),
    ).toBeNull();
    expect(
      parseSharedQuote(
        { ...offer, published: istanbul, slots: [evening] },
        selection,
      )?.slots,
    ).toEqual([evening]);
    expect(
      parseSharedQuote(
        {
          ...offer,
          slots: [slot, { ...slot, startsAt: "2030-01-07T13:00:00+03:00" }],
        },
        selection,
      ),
    ).toBeNull();
  });
  it("prefills only an unambiguous location and professional on the business day", () => {
    const business = { ...published.business, timezone: "Europe/Istanbul" };
    const generic = {
      businessId: target.businessId,
      serviceId: target.serviceId,
    };
    const instant = new Date("2030-01-06T22:30:00Z");
    expect(
      initialSharedBookingSelection(
        generic,
        { ...published, business },
        instant,
      ),
    ).toEqual({
      locationId: "location",
      professionalId: "staff",
      date: "2030-01-07",
    });
    expect(
      initialSharedBookingSelection(
        generic,
        {
          ...published,
          business,
          locations: [...published.locations, { id: "other", name: "Other" }],
        },
        instant,
      ).locationId,
    ).toBe("");
  });
  it("does not treat a pending receipt as confirmed or accept a foreign record", () => {
    expect(parseSharedReceipt(receipt, target)?.status).toBe("PENDING");
    expect(
      parseSharedReceipt(
        {
          ...receipt,
          requestsExpertConsultation: true,
          customerNote: "private",
        },
        target,
      ),
    ).toMatchObject({ requestsExpertConsultation: true });
    expect(
      parseSharedReceipt(
        {
          ...receipt,
          requestsExpertConsultation: true,
          customerNote: "private",
        },
        target,
      ),
    ).not.toHaveProperty("customerNote");
    expect(
      parseSharedReceipt(
        { ...receipt, requestsExpertConsultation: "true" },
        target,
      ),
    ).toBeNull();
    for (const changed of [
      { businessId: "other" },
      { serviceId: "other" },
      { professionalId: "other" },
      { id: "bad/id" },
      { status: "SUCCESS" },
      { startsAt: "invalid" },
      { price: "NaN" },
    ])
      expect(parseSharedReceipt({ ...receipt, ...changed }, target)).toBeNull();
  });
});
