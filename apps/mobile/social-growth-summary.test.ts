import { describe, expect, it } from "vitest";
import { socialChannel, socialTouchSummary } from "./social-growth-summary";
describe("growth source measurement", () => {
  it.each([
    [" IG ", "INSTAGRAM"],
    ["fb", "FACEBOOK"],
    ["TikTok", "TIKTOK"],
    ["whatsapp", "WHATSAPP"],
    ["google", "GOOGLE"],
    ["youtube", "YOUTUBE"],
    ["constructor", "OTHER"],
    ["__proto__", "OTHER"],
    ["instagram.example", "OTHER"],
  ])("classifies %s as %s", (source, channel) => {
    expect(socialChannel(source)).toBe(channel);
  });
  it("aggregates touches, not distinct identities", () => {
    expect(
      socialTouchSummary([
        { source: "ig", touches: 2, subjects: "2" },
        { source: "instagram", touches: 3, subjects: "3" },
      ]),
    ).toEqual([{ channel: "INSTAGRAM", touches: 5 }]);
  });
  it.each([
    null,
    {},
    [{ source: "ig", touches: -1 }],
    [{ source: "ig", touches: 1.5 }],
    [{ source: "ig", touches: "2" }],
    [
      { source: "ig", touches: 1 },
      { source: "ig", touches: 2 },
    ],
    [
      { source: "ig", touches: Number.MAX_SAFE_INTEGER },
      { source: "instagram", touches: 1 },
    ],
  ])("rejects invalid or overflowing counts %#", (input) => {
    expect(socialTouchSummary(input)).toBeNull();
  });
  it("keeps empty data distinct from invalid data", () => {
    expect(socialTouchSummary([])).toEqual([]);
  });
});
