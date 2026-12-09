import { describe, expect, it } from "vitest";
import { labels, parseReferralSummary } from "./growth-referral-validation";
const base = {
  metric: "REFERRAL_RECORD_CURRENT_STATE",
  since: "2026-11-07T00:00:00Z",
  until: "2026-12-07T00:00:00Z",
  total: 2,
  states: [{ state: "CREATED", count: 2 }],
};
describe("referral current state summary", () => {
  it("accepts every supported state", () => {
    const states = Object.keys(labels).map((state) => ({ state, count: 1 }));
    expect(
      parseReferralSummary({ ...base, states, total: states.length })?.states,
    ).toHaveLength(states.length);
  });
  it("accepts empty cohort", () =>
    expect(parseReferralSummary({ ...base, total: 0, states: [] })?.total).toBe(
      0,
    ));
  it.each([
    { total: 3 },
    { states: [{ state: "UNKNOWN", count: 2 }] },
    {
      states: [
        { state: "CREATED", count: 1 },
        { state: "CREATED", count: 1 },
      ],
    },
    { states: [{ state: "CREATED", count: -2 }] },
    { states: [{ state: "CREATED", count: 2.5 }] },
    { until: "2026-12-08T00:00:00Z" },
    { metric: "COMPLETED_BOOKINGS" },
  ])("rejects invalid summary %#", (patch) =>
    expect(parseReferralSummary({ ...base, ...patch })).toBeNull(),
  );
});
