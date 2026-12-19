import { expect, it } from "vitest";
import { unchangedPhotoPolicy } from "./visual-report-view";
it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "requires the same reviewed consent after picking a %s photo",
  (area) => {
    const policy = { notice: "Onay metni", version: "1", retentionHours: 24 };
    const fresh = { area, available: true as const, policy, reason: "READY" };
    expect(unchangedPhotoPolicy(policy, fresh, area)).toBe(true);
    for (const changed of [
      { version: "2" },
      { notice: "Yeni metin" },
      { retentionHours: 48 },
      { retentionHours: 0 },
    ])
      expect(
        unchangedPhotoPolicy(
          policy,
          { ...fresh, policy: { ...policy, ...changed } },
          area,
        ),
      ).toBe(false);
    expect(
      unchangedPhotoPolicy(policy, fresh, area === "HAIR" ? "SKIN" : "HAIR"),
    ).toBe(false);
    expect(
      unchangedPhotoPolicy(
        policy,
        {
          area,
          available: false,
          policy: null,
          reason: "AREA_READINESS_REQUIRED",
        },
        area,
      ),
    ).toBe(false);
  },
);
