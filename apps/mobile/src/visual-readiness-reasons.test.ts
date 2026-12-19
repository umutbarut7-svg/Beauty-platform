import { describe, expect, it, vi } from "vitest";
import {
  areaCapability,
  areaReadinessMessage,
  readAreaReadiness,
} from "../visual-report-view";
import type { MvpApiClient } from "@beauty-platform/types";
const closed = (area: "HAIR" | "SKIN" | "NAIL", reason: string) => ({
  area,
  available: false,
  policy: null,
  reason,
});
describe("visual readiness admission categories", () => {
  it("preserves only known, scoped readiness categories", () => {
    expect(
      areaCapability(closed("HAIR", "AI_COST_ADMISSION_REQUIRED"), "HAIR")
        .reason,
    ).toBe("AI_COST_ADMISSION_REQUIRED");
    expect(
      areaReadinessMessage(
        areaCapability(closed("HAIR", "AI_COST_ADMISSION_REQUIRED"), "HAIR"),
      ),
    ).toContain("bütçe");
    expect(
      areaCapability(
        closed("SKIN", "SKIN_PROVIDER_ACCEPTANCE_REQUIRED"),
        "SKIN",
      ).reason,
    ).toBe("SKIN_PROVIDER_ACCEPTANCE_REQUIRED");
    expect(
      areaCapability(
        closed("SKIN", "NAIL_PROVIDER_ACCEPTANCE_REQUIRED"),
        "SKIN",
      ).reason,
    ).toBe("AREA_READINESS_REQUIRED");
    expect(
      areaCapability(closed("SKIN", "PRIVATE_STORAGE_REQUIRED"), "NAIL").reason,
    ).toBe("AREA_READINESS_REQUIRED");
    expect(
      areaCapability(closed("HAIR", "server private detail"), "HAIR").reason,
    ).toBe("AREA_READINESS_REQUIRED");
  });
  it("keeps malformed policies closed and never treats a reason as readiness", () => {
    expect(
      areaCapability(
        {
          area: "HAIR",
          available: true,
          policy: null,
          reason: "RUNTIME_PROBE_REQUIRED",
        },
        "HAIR",
      ),
    ).toMatchObject({
      available: false,
      policy: null,
      reason: "AREA_READINESS_REQUIRED",
    });
    expect(
      areaReadinessMessage(
        areaCapability(
          {
            area: "HAIR",
            available: true,
            policy: { version: "v1", notice: "Consent", retentionHours: 24 },
            reason: "RUNTIME_PROBE_REQUIRED",
          },
          "HAIR",
        ),
      ),
    ).toBe("Fotoğraf izni alınabilir.");
  });
  it("reads all three areas once without requesting analysis or photo upload", async () => {
    const request = vi.fn().mockResolvedValue({
      items: [
        closed("HAIR", "PRIVATE_STORAGE_REQUIRED"),
        closed("SKIN", "SKIN_PROVIDER_ACCEPTANCE_REQUIRED"),
        closed("NAIL", "NAIL_PROVIDER_ACCEPTANCE_REQUIRED"),
      ],
    });
    const api = { request } as Pick<MvpApiClient, "request">;
    const areas = await readAreaReadiness(api);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("/mvp/v1/photos/policies");
    expect(areas.HAIR.available).toBe(false);
    expect(areas.SKIN.reason).toBe("SKIN_PROVIDER_ACCEPTANCE_REQUIRED");
    expect(areas.NAIL.reason).toBe("NAIL_PROVIDER_ACCEPTANCE_REQUIRED");
  });
});
