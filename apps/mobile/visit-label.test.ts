import { it, expect } from "vitest";
import { visitTime, visitContext } from "./visit-label";
const own = {
  id: "v",
  businessId: "b",
  businessName: "Studio",
  locationName: "Center",
  staffName: "Expert",
  timezone: "Europe/Istanbul",
};
const visit = {
  id: "v",
  businessId: "b",
  startsAt: "2027-12-31T22:30:00Z",
  own,
};
const shop = { id: "b", timezone: "America/New_York" };
it("uses the visited branch at the year boundary regardless of current workspace", () => {
  expect(visitTime(visit, shop)).toMatch(
    /1 Ocak 2028.*01:30.*Europe\/Istanbul/,
  );
  expect(visitContext(visit).place).toBe("Studio · Center · Expert");
  expect(
    visitTime({ ...visit, own: { ...own, timezone: "America/New_York" } }),
  ).toMatch(/31 Aralık 2027.*17:30/);
});
it("uses the same business zone for staff start, end and history across DST", () => {
  const staff = { ...visit, own: undefined };
  expect(visitTime(staff, shop, "2027-03-14T06:30:00Z")).toContain("01:30");
  expect(visitTime(staff, shop, "2027-03-14T07:30:00Z")).toContain("03:30");
  expect(visitTime(staff, { ...shop, id: "other" })).toContain("22:30 · UTC");
});
it("does not attribute a different receipt or silently use phone time", () => {
  for (const mismatch of [{ id: "other" }, { businessId: "another" }]) {
    const other = { ...visit, own: { ...own, ...mismatch } };
    expect(visitContext(other, shop).place).toBe("");
    expect(visitTime(other, shop)).toContain("22:30 · UTC");
  }
  expect(
    visitTime({ ...visit, own: { ...own, timezone: "Unknown/Zone" } }),
  ).toContain("22:30 · UTC");
});
