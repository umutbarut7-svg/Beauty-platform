import { describe, expect, it } from "vitest";
import type { MvpCatalog } from "@beauty-platform/types";
import {
  canBookSharedSelection,
  hasUnknownStaffLocations,
  initialBookingSelection,
  locationLabel,
  preferredStaffForBooking,
  readQuotedBookingSlots,
  staffForBooking,
} from "../booking-options";

const catalog: MvpCatalog = {
  id: "business",
  name: "Salon",
  isVerified: false,
  services: [],
  locations: [
    { id: "branch-first", name: "Küçükyalı" },
    { id: "branch-second", name: "Küçükyalı" },
  ],
  staff: [
    {
      id: "assigned",
      displayName: "Umut",
      services: [{ serviceId: "hair" }],
      locations: [{ locationId: "branch-second" }],
    },
    {
      id: "other-service",
      displayName: "Other",
      services: [{ serviceId: "nails" }],
      locations: [{ locationId: "branch-first" }],
    },
    {
      id: "unassigned",
      displayName: "Unassigned",
      services: [{ serviceId: "hair" }],
      locations: [],
    },
  ],
};

describe("booking branch and service eligibility", () => {
  it("prefills the only viable branch and professional without inventing an assignment", () => {
    expect(initialBookingSelection(catalog, "hair")).toEqual({
      locationId: "branch-second",
      staffId: "assigned",
    });
    expect(initialBookingSelection(catalog, "hair", "unassigned")).toEqual({
      locationId: "",
      staffId: "",
    });
  });
  it("accepts quoted slots only for eligible staff and rejects missing or conflicting terms", () => {
    const slot = {
      staffId: "assigned",
      startsAt: "2030-01-07T10:00:00Z",
      endsAt: "2030-01-07T10:45:00Z",
      quote: { price: "125.50", currency: "TRY" },
    };
    expect(readQuotedBookingSlots([slot], ["assigned"])).toEqual([slot]);
    expect(() => readQuotedBookingSlots([slot], ["unassigned"])).toThrow();
    expect(() =>
      readQuotedBookingSlots([{ ...slot, quote: undefined }], ["assigned"]),
    ).toThrow();
    expect(() =>
      readQuotedBookingSlots(
        [slot, { ...slot, startsAt: "2030-01-07T13:00:00+03:00" }],
        ["assigned"],
      ),
    ).toThrow();
  });
  it("requires the exact shared service and professional in a current eligible branch", () => {
    const target = {
      businessId: "business",
      serviceId: "hair",
      professionalId: "assigned",
    };
    const publishedCatalog = {
      ...catalog,
      services: [
        {
          id: "hair",
          name: "Hair",
          price: "100",
          currency: "TRY",
          durationMinutes: 30,
        },
      ],
    };
    expect(canBookSharedSelection(publishedCatalog, target)).toBe(true);
    expect(canBookSharedSelection(catalog, target)).toBe(false);
    expect(
      canBookSharedSelection(publishedCatalog, {
        ...target,
        professionalId: "unassigned",
      }),
    ).toBe(false);
    expect(
      canBookSharedSelection(publishedCatalog, {
        ...target,
        businessId: "other",
      }),
    ).toBe(false);
  });
  it("carries a discovered expert into booking only after branch and service eligibility are confirmed", () => {
    expect(preferredStaffForBooking(catalog, "hair", "", "assigned")).toBe("");
    expect(
      preferredStaffForBooking(catalog, "hair", "branch-first", "assigned"),
    ).toBe("");
    expect(
      preferredStaffForBooking(catalog, "nails", "branch-second", "assigned"),
    ).toBe("");
    expect(
      preferredStaffForBooking(catalog, "hair", "branch-second", "unassigned"),
    ).toBe("");
    expect(
      preferredStaffForBooking(catalog, "hair", "branch-second", "assigned"),
    ).toBe("assigned");
  });
  it("does not offer a professional assigned only to the other identically named branch", () => {
    expect(staffForBooking(catalog, "hair", "branch-first")).toEqual([]);
    expect(
      staffForBooking(catalog, "hair", "branch-second").map(
        (staff) => staff.id,
      ),
    ).toEqual(["assigned"]);
  });
  it("does not invent branch eligibility when a catalogue omits staff locations", () => {
    const legacy = {
      ...catalog,
      staff: catalog.staff.map((staff) => ({
        id: staff.id,
        displayName: staff.displayName,
        services: staff.services,
      })),
    };
    expect(staffForBooking(legacy, "hair", "branch-first")).toEqual([]);
    expect(staffForBooking(legacy, "hair", "branch-second")).toEqual([]);
    expect(hasUnknownStaffLocations(legacy, "hair")).toBe(true);
  });
  it("keeps confirmed professionals usable while excluding unknown branch assignments", () => {
    const mixed = {
      ...catalog,
      staff: [
        catalog.staff[0]!,
        {
          id: "legacy",
          displayName: "Legacy",
          services: [{ serviceId: "hair" }],
        },
      ],
    };
    expect(staffForBooking(mixed, "hair", "branch-first")).toEqual([]);
    expect(
      staffForBooking(mixed, "hair", "branch-second").map((staff) => staff.id),
    ).toEqual(["assigned"]);
  });
  it("distinguishes known empty assignments and unrelated services from unknown location data", () => {
    expect(hasUnknownStaffLocations(catalog, "hair")).toBe(false);
    const unrelated = {
      ...catalog,
      staff: [
        {
          id: "other",
          displayName: "Other",
          services: [{ serviceId: "nails" }],
        },
      ],
    };
    expect(hasUnknownStaffLocations(unrelated, "hair")).toBe(false);
  });
  it("distinguishes duplicate branch names without changing their identifiers", () => {
    const labels = catalog.locations.map((location) =>
      locationLabel(location, catalog.locations),
    );
    expect(new Set(labels).size).toBe(2);
    expect(labels.every((label) => label.startsWith("Küçükyalı · "))).toBe(
      true,
    );
    expect(locationLabel(catalog.locations[0]!, [catalog.locations[0]!])).toBe(
      "Küçükyalı",
    );
  });
});
