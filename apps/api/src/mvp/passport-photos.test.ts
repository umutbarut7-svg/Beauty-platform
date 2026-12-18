import { afterEach, it, vi, expect } from "vitest";
import { VisualService } from "./visual.service.js";
afterEach(() => {
  vi.unstubAllEnvs();
});
it("only serves a published completed visit's owner and rechecks consent after storage access", async () => {
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  vi.stubEnv("MVP_PHOTO_POLICY_REVIEWED", "true");
  vi.stubEnv("MVP_PHOTO_POLICY_VERSION", "test");
  vi.stubEnv("MVP_PHOTO_NOTICE", "test notice");
  vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "24");
  vi.stubEnv("MVP_PHOTO_AUDIT_RETENTION_DAYS", "7");
  vi.stubEnv("MVP_S3_ENABLED", "true");
  vi.stubEnv("MVP_S3_BUCKET", "test");
  vi.stubEnv("AWS_REGION", "test");
  const visit = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValue({ id: "v" });
  const photo = vi
    .fn()
    .mockResolvedValueOnce({
      objectKey: "private",
      bytes: 1,
      mime: "image/jpeg",
    })
    .mockResolvedValueOnce(null);
  const read = vi.fn().mockResolvedValue(Buffer.from("private"));
  const service = new VisualService(
    {
      beautyJobResult: { findFirst: visit },
      mvpPhoto: { findFirst: photo },
    } as never,
    { sanitizedJpeg: read } as never,
    {} as never,
    {} as never,
    { consume: async () => ({ allowed: true }) } as never,
  );
  const preview = () =>
    service.passportPreview({ id: "owner" } as never, "v", "photo");
  await expect(preview()).rejects.toThrow("PASSPORT_VISIT_UNAVAILABLE");
  expect(read).not.toHaveBeenCalled();
  expect(visit).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        id: "v",
        passportPublishedAt: { not: null },
        appointment: { status: "COMPLETED", customer: { userId: "owner" } },
      },
    }),
  );
  await expect(preview()).rejects.toThrow("PHOTO_UNAVAILABLE");
  expect(read).toHaveBeenCalledTimes(1);
  expect(photo).toHaveBeenCalledTimes(2);
  expect(photo).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        id: "photo",
        ownerId: "owner",
        revokedAt: null,
        deletedAt: null,
        consent: expect.objectContaining({
          ownerId: "owner",
          revokedAt: null,
          purpose: "SELF_ANALYSIS",
          policyVersion: "test",
        }),
      }),
    }),
  );
});
