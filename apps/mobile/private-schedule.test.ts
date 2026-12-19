import { expect, it } from "vitest";
import { careDates, type Plan } from "./care-plan";
const hair: Plan = { goal: "a", step: "b", interval: -1, date: "2028-01-31" };
it("anchors monthly plans on the original day after short months", () => {
  expect(careDates({ hair }, "both", "2028-02-10").map((d) => d.date)).toEqual([
    "2028-02-29",
    "2028-03-31",
    "2028-04-30",
  ]);
});
it("advances stale daily dates without merging plans", () => {
  const skin: Plan = { ...hair, interval: 1 };
  expect(
    careDates({ hair, skin }, "both", "2029-02-28")
      .slice(0, 3)
      .map((d) => [d.area, d.date]),
  ).toEqual([
    ["hair", "2029-02-28"],
    ["skin", "2029-02-28"],
    ["skin", "2029-03-01"],
  ]);
});
