import { afterEach, expect, it, vi } from "vitest";
import { validate } from "class-validator";
import { VisualService } from "./visual.service.js";
import {
  PhotoConsentDto,
  VisualAnswersDto,
  VisualSessionDto,
} from "./visual.dto.js";
afterEach(() => vi.unstubAllEnvs());
it("limits new consent, sessions and follow-ups to the supported independent area", async () => {
  for (const item of [
    Object.assign(new PhotoConsentDto(), {
      accepted: true,
      policyVersion: "policy",
    }),
    Object.assign(new VisualSessionDto(), {
      intent: "hair",
      target: "hair",
      photoId: "photo",
    }),
    Object.assign(new VisualAnswersDto(), { expectedAttempt: 1, answers: [] }),
  ]) {
    for (const area of [undefined, "HAIR", "SKIN", "BOTH", null]) {
      const errors = await validate(Object.assign(item, { area }));
      expect(errors.length === 0).toBe(area === undefined || area === "HAIR");
    }
  }
});
it("rejects unsupported policy queries and checks current owner, area and notice before accepting bytes", async () => {
  for (const [k, v] of Object.entries({
    STAGE33_MVP_ENABLED: "true",
    MVP_PHOTO_POLICY_REVIEWED: "true",
    MVP_PHOTO_POLICY_VERSION: "v1",
    MVP_PHOTO_NOTICE: "test",
    MVP_PHOTO_RETENTION_HOURS: "1",
    MVP_PHOTO_AUDIT_RETENTION_DAYS: "1",
    MVP_S3_ENABLED: "true",
    MVP_S3_BUCKET: "test",
    AWS_REGION: "us-east-1",
    MVP_AI_ENABLED: "true",
    OPENAI_API_KEY: "test",
    OPENAI_VISION_MODEL: "fixture",
  }))
    vi.stubEnv(k, v);
  const findFirst = vi.fn().mockResolvedValue(null);
  const canRequest = vi.fn(() => true);
  const service = new VisualService(
    { mvpPhotoConsent: { findFirst } } as never,
    {} as never,
    { canRequest } as never,
    {} as never,
    {} as never,
  );
  expect(service.capability("SKIN")).toMatchObject({
    available: false,
    policy: null,
  });
  expect(service.capability(["HAIR", "SKIN"])).toMatchObject({
    available: false,
    policy: null,
  });
  expect(canRequest).not.toHaveBeenCalled();
  expect(service.capability("HAIR")).toMatchObject({
    area: "HAIR",
    available: true,
  });
  await expect(
    service.assertUploadConsent(
      { id: "owner", role: "CUSTOMER", email: "owner@example.test" },
      "c",
    ),
  ).rejects.toMatchObject({ status: 404 });
  expect(findFirst.mock.calls[0]![0].where).toMatchObject({
    id: "c",
    ownerId: "owner",
    area: "HAIR",
    policyVersion: "v1",
    revokedAt: null,
    expiresAt: { gt: expect.any(Date) },
  });
});
