import { it, expect } from "vitest";
import { careHistory, sessionChange, type Plan } from "./care-plan";
const row: Plan = {
  goal: "Saç",
  step: "Bakım",
  date: "2026-12-01",
  interval: 7,
  revision: "remote",
  completed: [
    "2026-12-15",
    "2026-12-01",
    "2026-12-15",
    "2026-02-30",
    "2026-12-22",
  ],
};
it("keeps saved data out of session drafts across areas and after revocation", () => {
  const temp = { ...row, revision: undefined, goal: "Cilt" };
  const result = sessionChange({ hair: row }, "skin", temp);
  expect(result.hair).toBeUndefined();
  expect(result.skin?.completed).toBeUndefined();
  expect(result.skin?.goal).toBe("Cilt");
  expect(sessionChange(result, "skin")).toEqual({});
});
it("shows only recorded calendar days in selected areas, without guessing old step text", () => {
  const saved = { hair: row, skin: { ...row, completed: ["2026-12-15"] } };
  expect(careHistory(saved, "both", "2026-12-17")).toEqual([
    { area: "hair", date: "2026-12-15" },
    { area: "skin", date: "2026-12-15" },
    { area: "hair", date: "2026-12-01" },
  ]);
  expect(careHistory(saved, "skin", "2026-12-17")).toHaveLength(1);
  expect(
    careHistory(
      { skin: { ...row, revision: undefined } },
      "skin",
      "2026-12-17",
    ),
  ).toEqual([]);
});
