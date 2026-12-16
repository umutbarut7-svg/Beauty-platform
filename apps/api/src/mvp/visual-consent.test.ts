import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VisualService } from "./visual.service.js";

describe("private visual session consent", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stops before analysis if consent was withdrawn during storage retrieval", async () => {
    vi.stubEnv("STAGE33_MVP_ENABLED", "true");
    vi.stubEnv("MVP_PHOTO_POLICY_REVIEWED", "true");
    vi.stubEnv("MVP_PHOTO_POLICY_VERSION", "test-v1");
    vi.stubEnv("MVP_PHOTO_NOTICE", "Private test notice");
    vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "24");
    vi.stubEnv("MVP_PHOTO_AUDIT_RETENTION_DAYS", "7");
    vi.stubEnv("MVP_AI_ENABLED", "true");
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.stubEnv("OPENAI_VISION_MODEL", "test");
    vi.stubEnv("MVP_AI_PUBLIC_VISION_COST_CONFIGURATION_ID", "fixture-rate");
    vi.stubEnv("MVP_AI_VISION_MAX_INPUT_TOKENS", "1000");
    vi.stubEnv("MVP_S3_ENABLED", "true");
    vi.stubEnv("MVP_S3_BUCKET", "test");
    vi.stubEnv("AWS_REGION", "test");
    let revoked = false;
    const findFirst = vi.fn(async () =>
      revoked ? null : { objectKey: "key", bytes: 1, mime: "image/jpeg" },
    );
    const db = {
      mvpPhoto: { findFirst },
      mvpPhotoAnalysis: {
        findFirst: async () => ({
          photoId: "photo",
          status: "CREATED",
          attempts: 0,
          answers: [],
        }),
        updateMany: async () => ({ count: 1 }),
      },
    };
    const storage = {
      sanitizedJpeg: async () => {
        revoked = true;
        return Buffer.alloc(1);
      },
    };
    const analyzeForActor = vi.fn();
    const service = new VisualService(
      db as never,
      storage as never,
      { canRequest: () => true, analyzeForActor } as never,
      { consume: async () => undefined } as never,
      {} as never,
    );
    await expect(
      service.analyze({ id: "owner" } as never, "session", [], 0),
    ).rejects.toThrow("PHOTO_UNAVAILABLE");
    expect(revoked).toBe(true);
    expect(analyzeForActor).not.toHaveBeenCalled();
    expect(findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          ownerId: "owner",
          consent: expect.objectContaining({
            ownerId: "owner",
            revokedAt: null,
            policyVersion: "test-v1",
            noticeHash: createHash("sha256")
              .update("Private test notice")
              .digest("hex"),
          }),
        }),
      }),
    );
  });
});
