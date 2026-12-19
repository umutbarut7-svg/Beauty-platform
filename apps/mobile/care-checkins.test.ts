import { expect, it } from "vitest";
import {
  careDates,
  planError,
  previousCareDates,
  type Plan,
} from "./care-plan";

const recurring: Plan = {
  goal: "Saç bakımı",
  step: "Kendi bakım adımım",
  date: "2028-01-31",
  interval: -1,
  revision: "saved",
  completed: [],
};

it("recovers the latest monthly calendar day after a short month", () => {
  expect(previousCareDates({ hair: recurring }, "hair", "2028-03-01")).toEqual([
    { area: "hair", date: "2028-02-29" },
  ]);
  expect(careDates({ hair: recurring }, "hair", "2028-03-01")[0]?.date).toBe(
    "2028-03-31",
  );
  expect(
    previousCareDates({ hair: recurring }, "hair", "2029-03-01")[0]?.date,
  ).toBe("2029-02-28");
});

it("uses the most recent actual day, not a future occurrence or all missed days", () => {
  const weekly = { ...recurring, interval: 7 as const };
  expect(
    previousCareDates({ hair: weekly }, "both", "2028-03-01")[0]?.date,
  ).toBe("2028-02-28");
  const daily = { ...recurring, interval: 1 as const };
  expect(previousCareDates({ hair: daily }, "both", "2028-01-31")).toEqual([]);
  expect(
    previousCareDates({ hair: daily }, "both", "2028-02-01")[0]?.date,
  ).toBe("2028-01-31");
  expect(previousCareDates({ hair: daily }, "both", "2028-01-30")).toEqual([]);
});

it("does not show completed days, transient plans, or the other area's records", () => {
  const hair = { ...recurring, completed: ["2028-02-29"] };
  const skin = { ...recurring, interval: 1 as const };
  expect(previousCareDates({ hair, skin }, "hair", "2028-03-01")).toEqual([]);
  expect(previousCareDates({ hair, skin }, "skin", "2028-03-01")).toEqual([
    { area: "skin", date: "2028-02-29" },
  ]);
  expect(
    previousCareDates(
      { skin: { ...skin, revision: undefined } },
      "both",
      "2028-03-01",
    ),
  ).toEqual([]);
  expect(
    previousCareDates(
      { hair: { ...recurring, interval: 0 } },
      "both",
      "2028-03-01",
    ),
  ).toEqual([]);
});

it("does not allow dates outside the persisted calendar's API contract", () => {
  expect(
    planError({ ...recurring, date: "2100-01-01" }, "2028-01-01"),
  ).toBeTruthy();
  expect(
    planError({ ...recurring, date: "2028-02-29" }, "2028-01-01"),
  ).toBeNull();
  expect(previousCareDates({ hair: recurring }, "both", "not-a-date")).toEqual(
    [],
  );
});
