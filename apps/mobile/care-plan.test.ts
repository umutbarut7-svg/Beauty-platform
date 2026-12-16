import { expect, it } from "vitest";
import { careDates, planError, type Plan } from "./care-plan";
const hair: Plan = { date: "2028-02-28", goal: "A", step: "B", interval: 1 };
const skin: Plan = { date: "2028-02-29", goal: "C", step: "D", interval: 0 };
it("separates areas, including across leap day", () => {
  expect(careDates({ hair, skin }, "hair").map((x) => x.date)).toEqual([
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
  ]);
  expect(careDates({ hair, skin }, "skin")).toHaveLength(1);
  expect(careDates({ hair, skin }, "both").map((x) => x.area)).toEqual([
    "hair",
    "hair",
    "skin",
    "hair",
  ]);
});
it("keeps the other program when an area is invalid or removed", () => {
  const invalid = { ...hair, date: "2028-02-30" };
  expect(planError(invalid, "2028-02-01")).toBeTruthy();
  expect(careDates({ hair: invalid, skin }, "both")).toEqual(
    careDates({ skin }, "both"),
  );
  expect(careDates({ hair }, "both")).toEqual(
    careDates({ hair, skin }, "hair"),
  );
});
