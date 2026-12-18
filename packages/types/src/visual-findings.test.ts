import { expect, it } from "vitest";
import {
  VISUAL_FINDING_SCHEMA,
  visualFindingFields,
  readVisualFindings,
  hasUnverifiedVisualMetric,
} from "./visual-findings.js";
import type { VisualArea } from "./mvp-visual.js";

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "requires complete %s evidence without converting uncertainty to a score",
  (area) => {
    const fields = visualFindingFields(area);
    const values = Object.fromEntries(
      Object.keys(fields).map((key) => [key, "UNKNOWN"]),
    );
    const row = { schema: VISUAL_FINDING_SCHEMA, area, values };
    expect(readVisualFindings(row, area, "NEEDS_INFORMATION")).toEqual(row);
    expect(readVisualFindings(row, area, "PLAN")).toBeNull();
    const key = Object.keys(fields)[0]!;
    const code = Object.keys(fields[key]!.values).find((v) => v !== "UNKNOWN")!;
    const plan = { ...row, values: { ...values, [key]: code } };
    expect(readVisualFindings(plan, area, "PLAN")).toEqual(plan);
    expect(readVisualFindings(plan, area, "NEEDS_INFORMATION")).toBeNull();
    expect(
      readVisualFindings(
        plan,
        (area === "HAIR" ? "SKIN" : "HAIR") as VisualArea,
        "PLAN",
      ),
    ).toBeNull();
    for (const patch of [
      { ...values, [key]: 88 },
      { ...values, [key]: "DIAGNOSED" },
      { ...values, [key]: "90%" },
      { ...values, score: "UNKNOWN" },
    ])
      expect(
        readVisualFindings({ ...row, values: patch }, area, "PLAN"),
      ).toBeNull();
    expect(readVisualFindings({ ...row, values: {} }, area, "PLAN")).toBeNull();
  },
);
it("rejects explicit fabricated appearance measurements but not care durations", () => {
  for (const text of [
    "Nem %78",
    "90% benzerlik",
    "Yüzde 83",
    "Cilt skoru: 82",
    "7/10",
    "85 puan",
    "hydration 27",
    "８０％",
  ])
    expect(hasUnverifiedVisualMetric(text)).toBe(true);
  for (const text of [
    "2 hafta bakım",
    "Görselde parlaklık seçiliyor",
    "Nem oranı ölçülmedi.",
  ])
    expect(hasUnverifiedVisualMetric(text)).toBe(false);
});
