import { expect, it } from "vitest";
import {
  careDates,
  planError,
  toggleArea,
  included,
  type Plan,
} from "./care-plan";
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

it("supports every independent selection and never leaves an empty panel", () => {
  expect(toggleArea("hair", "hair")).toBe("hair");
  expect(toggleArea("hair", "skin")).toBe("both");
  expect(toggleArea("both", "nail")).toBe("all");
  expect(toggleArea("all", "hair")).toBe("skin-nail");
  expect(toggleArea("all", "skin")).toBe("hair-nail");
  expect(toggleArea("skin-nail", "skin")).toBe("nail");
  expect(included("both", "nail")).toBe(false);
  const nail = { ...skin, goal: "Tırnak" };
  expect(
    careDates({ hair, skin, nail }, "skin-nail").map((x) => x.area),
  ).toEqual(["skin", "nail"]);
});
