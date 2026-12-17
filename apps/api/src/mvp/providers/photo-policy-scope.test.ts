import { afterEach, expect, it, vi } from "vitest";
import { photoPolicy } from "./provider-config.js";
afterEach(() => vi.unstubAllEnvs());
it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "blocks unreadable consent and preserves reviewed bytes for %s",
  (area) => {
    const prefix = area === "HAIR" ? "MVP_PHOTO_" : "MVP_" + area + "_PHOTO_";
    const notice = "İzin metni\nİkinci satır ";
    for (const [key, value] of Object.entries({
      POLICY_REVIEWED: "true",
      POLICY_VERSION: "v1",
      NOTICE: notice,
      RETENTION_HOURS: "720",
      AUDIT_RETENTION_DAYS: "31",
    }))
      vi.stubEnv(prefix + key, value);
    expect(photoPolicy(area)).toEqual({
      version: "v1",
      notice,
      retentionHours: 720,
      auditDays: 31,
    });
    vi.stubEnv(prefix + "NOTICE", " \u200b\n");
    expect(photoPolicy(area)).toBeNull();
    vi.stubEnv(prefix + "NOTICE", notice);
    vi.stubEnv(prefix + "POLICY_VERSION", "v1\u202e");
    expect(photoPolicy(area)).toBeNull();
  },
);
