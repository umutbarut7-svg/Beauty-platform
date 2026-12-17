import { it, expect } from "vitest";
import { areaCapability, unchangedPhotoPolicy } from "./visual-report-view";
const policy = { version: "v1", notice: "İzin metni", retentionHours: 1 };
it.each([
  { notice: "\u200b" },
  { version: "\u200e" },
  { notice: "x".repeat(10001) },
  { version: "v".repeat(101) },
  { retentionHours: 721 },
  { retentionHours: 0.5 },
])("blocks invalid policy #%# before picker and upload", (change) => {
  const invalid = { ...policy, ...change };
  const capability = {
    area: "SKIN" as const,
    available: true,
    policy: invalid,
    reason: "READY",
  };
  expect(areaCapability(capability, "SKIN").available).toBe(false);
  expect(unchangedPhotoPolicy(invalid, capability, "SKIN")).toBe(false);
});
