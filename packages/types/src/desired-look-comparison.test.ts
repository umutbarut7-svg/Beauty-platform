import { expect, it } from "vitest";
import {
  deriveDesiredLookComparison,
  DESIRED_LOOK_COMPARISON_SCHEMA,
} from "./desired-look-comparison.js";
import { visualFindingFields } from "./visual-findings.js";

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "derives only visible %s category differences without score or certainty",
  (area) => {
    const fields = visualFindingFields(area);
    const unknown = Object.fromEntries(
      Object.keys(fields).map((key) => [key, "UNKNOWN"]),
    );
    const first = Object.keys(fields)[0]!,
      second = Object.keys(fields)[1]!;
    const firstCodes = Object.keys(fields[first]!.values).filter(
      (v) => v !== "UNKNOWN",
    );
    const secondCode = Object.keys(fields[second]!.values)[0]!;
    const current = {
      ...unknown,
      [first]: firstCodes[0],
      [second]: secondCode,
    };
    const target = { ...unknown, [first]: firstCodes[1], [second]: secondCode };
    const result = deriveDesiredLookComparison(area, { area, current, target });
    expect(result).toMatchObject({
      schema: DESIRED_LOOK_COMPARISON_SCHEMA,
      status: "CONSULTATION",
      area,
    });
    expect(result?.items).toContainEqual({
      feature: first,
      current: firstCodes[0],
      target: firstCodes[1],
      difference: "DIFFERENT_VISIBLE_CATEGORY",
    });
    expect(result?.items).toContainEqual({
      feature: second,
      current: secondCode,
      target: secondCode,
      difference: "SAME_VISIBLE_CATEGORY",
    });
    expect(
      result?.items.filter((x) => x.difference === "NOT_ASSESSABLE").length,
    ).toBe(Object.keys(fields).length - 2);
    expect(Object.keys(result!).sort()).toEqual([
      "area",
      "items",
      "schema",
      "status",
    ]);
    expect(
      deriveDesiredLookComparison(area, {
        area,
        current: unknown,
        target: unknown,
      })?.status,
    ).toBe("NEEDS_INFORMATION");
    expect(
      deriveDesiredLookComparison(area, { area, current, target: unknown })
        ?.status,
    ).toBe("NEEDS_INFORMATION");
    expect(
      deriveDesiredLookComparison(area, {
        area,
        current,
        target,
        similarity: 92,
      }),
    ).toBeNull();
    expect(
      deriveDesiredLookComparison(area, {
        area,
        current,
        target: { ...target, [first]: "90%" },
      }),
    ).toBeNull();
    expect(
      deriveDesiredLookComparison(area, {
        area: area === "HAIR" ? "SKIN" : "HAIR",
        current,
        target,
      }),
    ).toBeNull();
  },
);
