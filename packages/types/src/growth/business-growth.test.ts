import { describe, it, expect, vi } from "vitest";
import {
  parseGrowthDashboard,
  parseBookingCohort,
  readShareCandidates,
  prepareServiceShare,
} from "./business-growth.js";
const since = "2026-11-09T10:00:00Z",
  until = "2026-12-09T10:00:00Z";
const cohort = {
  metric: "CREATED_BOOKING_COHORT_CURRENT_OUTCOME",
  since,
  until,
  total: "7",
  completed: "3",
  cancelled: "1",
  noShow: "1",
  open: "2",
  unresolved: "0",
  dataState: "OBSERVED",
  channelAttribution: "NOT_VERIFIED",
};
const data = {
  businessId: "b",
  cohort,
  attribution: {
    metric: "ATTRIBUTION_TOUCHES",
    since,
    until,
    sources: [{ source: "instagram", touches: 5 }],
    truncated: false,
    identifiedSubjectsBySource: [],
    identifiedSubjectsTruncated: false,
  },
  bookings: {
    metric: "COMPLETED_BOOKINGS",
    since,
    until,
    bookings: "8",
    customers: "6",
    firstObservedCustomers: "2",
  },
  retention: {
    metric: "ADJACENT_PERIOD_REPEAT_CUSTOMERS",
    since: "2026-10-10T10:00:00Z",
    boundary: since,
    until,
    cohort: "4",
    returned: "2",
    notReturnedInWindow: "2",
  },
  referrals: {
    metric: "REFERRAL_RECORD_CURRENT_STATE",
    since,
    until,
    total: 1,
    states: [{ state: "CREATED", count: 1 }],
  },
};
describe("growth dashboard and public sharing", () => {
  it("rejects scope and inconsistent metrics", () => {
    expect(parseGrowthDashboard(data, "b").cohort.total).toBe("7");
    expect(() => parseGrowthDashboard(data, "other")).toThrow("scope");
    expect(() => parseBookingCohort({ ...cohort, total: "8" })).toThrow(
      "Inconsistent",
    );
    expect(() =>
      parseBookingCohort({ ...cohort, channelAttribution: "VERIFIED" }),
    ).toThrow();
    expect(() =>
      parseGrowthDashboard(
        { ...data, bookings: { ...data.bookings, customers: "9" } },
        "b",
      ),
    ).toThrow();
  });
  it("keeps private or inactive services out of share preparation", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: "s",
          businessId: "b",
          name: "Care",
          isActive: true,
          isBookable: true,
        },
        {
          id: "inactive",
          businessId: "b",
          name: "Other",
          isActive: false,
          isBookable: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "s",
          businessId: "other",
          name: "Care",
          isActive: true,
          isBookable: true,
        },
      ]);
    await expect(readShareCandidates({ request }, "b")).resolves.toEqual([
      { id: "s", name: "Care", available: true },
    ]);
    await expect(readShareCandidates({ request }, "b")).rejects.toThrow(
      "scope",
    );
  });
  it("requires published service identity and no customer result", async () => {
    const request = vi.fn().mockResolvedValue({
      business: { id: "other", name: "Other", timezone: "Europe/Istanbul" },
      service: {
        id: "s",
        name: "Care",
        price: "100",
        currency: "TRY",
        durationMinutes: 30,
      },
      locations: [],
      professionals: [],
    });
    await expect(
      prepareServiceShare({ request }, "https://links.orzell.app", {
        businessId: "b",
        serviceId: "s",
      }),
    ).rejects.toThrow();
    await expect(
      prepareServiceShare({ request }, "https://links.orzell.app", {
        businessId: "b",
        serviceId: "s",
        resultId: "r",
      }),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
