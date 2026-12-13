import { describe, expect, it } from "vitest";
import {
  parseBookingSummary,
  parseRetentionSummary,
} from "./growth-customer-metrics";
const booking = {
  metric: "COMPLETED_BOOKINGS",
  since: "2026-11-07T00:00:00Z",
  until: "2026-12-07T00:00:00Z",
  bookings: "12",
  customers: "8",
  firstObservedCustomers: "3",
};
const retention = {
  metric: "ADJACENT_PERIOD_REPEAT_CUSTOMERS",
  since: "2026-10-08T00:00:00Z",
  boundary: booking.since,
  until: booking.until,
  cohort: "8",
  returned: "3",
  notReturnedInWindow: "5",
};
describe("customer metric integrity", () => {
  it("accepts completed booking counts", () =>
    expect(parseBookingSummary(booking)?.customers).toBe("8"));
  it.each([
    { customers: "13" },
    { firstObservedCustomers: "9" },
    { bookings: "-1" },
    { bookings: "1.5" },
    { bookings: 12 },
    { until: "2026-12-08T00:00:00Z" },
    { metric: "ATTRIBUTION_TOUCHES" },
  ])("rejects invalid booking summary %#", (patch) =>
    expect(parseBookingSummary({ ...booking, ...patch })).toBeNull(),
  );
  it("accepts a balanced repeat cohort", () =>
    expect(parseRetentionSummary(retention)?.returned).toBe(3));
  it("accepts an empty cohort", () =>
    expect(
      parseRetentionSummary({
        ...retention,
        cohort: "0",
        returned: "0",
        notReturnedInWindow: "0",
      })?.cohort,
    ).toBe(0));
  it.each([
    { returned: "9" },
    { notReturnedInWindow: "4" },
    { cohort: "9007199254740992" },
    { returned: "-1" },
    { boundary: "2026-11-08T00:00:00Z" },
    { metric: "COMPLETED_BOOKINGS" },
  ])("rejects invalid retention summary %#", (patch) =>
    expect(parseRetentionSummary({ ...retention, ...patch })).toBeNull(),
  );
});
