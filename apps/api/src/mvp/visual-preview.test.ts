import { afterEach, expect, it, vi } from "vitest";
import { VisualService } from "./visual.service.js";
afterEach(() => vi.unstubAllEnvs());
const user = {
  id: "viewer",
  role: "CUSTOMER" as const,
  email: "viewer@example.test",
};
function fixture() {
  for (const [key, value] of Object.entries({
    STAGE33_MVP_ENABLED: "true",
    MVP_S3_ENABLED: "true",
    MVP_S3_BUCKET: "test",
    AWS_REGION: "us-east-1",
    MVP_PHOTO_POLICY_REVIEWED: "true",
    MVP_PHOTO_POLICY_VERSION: "v1",
    MVP_PHOTO_NOTICE: "test",
    MVP_PHOTO_RETENTION_HOURS: "1",
    MVP_PHOTO_AUDIT_RETENTION_DAYS: "1",
  }))
    vi.stubEnv(key, value);
  const expiresAt = new Date(Date.now() + 30000);
  const session = vi.fn().mockResolvedValue({
    status: "PLAN",
    attempts: 1,
    expiresAt,
    photoId: "photo",
  });
  const photo = vi.fn().mockResolvedValue({
    objectKey: "private",
    bytes: 10,
    mime: "image/jpeg",
    expiresAt,
    consent: { expiresAt },
  });
  const sanitizedJpeg = vi.fn().mockResolvedValue(Buffer.from("fixture"));
  const consume = vi.fn().mockResolvedValue({ allowed: true });
  const service = new VisualService(
    {
      mvpPhotoAnalysis: { findFirst: session },
      mvpPhoto: { findFirst: photo },
    } as never,
    { sanitizedJpeg } as never,
    {} as never,
    {} as never,
    { consume } as never,
  );
  return { service, session, photo, expiresAt, sanitizedJpeg, consume };
}
it("reads only the actor's session and current photo, without leaking a storage locator", async () => {
  const { service, session, photo, expiresAt } = fixture();
  expect(await service.reportPreview(user, "s")).toEqual({
    area: "HAIR",
    sessionId: "s",
    attempts: 1,
    expiresAt,
    jpeg: Buffer.from("fixture").toString("base64"),
  });
  expect(session.mock.calls[0]![0].where).toMatchObject({
    ownerId: user.id,
    id: "s",
    provider: "OPENAI",
  });
  expect(photo.mock.calls[0]![0].where).toMatchObject({
    ownerId: user.id,
    id: "photo",
    revokedAt: null,
    deletedAt: null,
    consent: {
      ownerId: user.id,
      revokedAt: null,
      policyVersion: "v1",
      area: "HAIR",
    },
  });
  expect(photo).toHaveBeenCalledTimes(2);
});
it("does not access private storage for missing sessions or over-limit reads", async () => {
  const { session, consume, service, sanitizedJpeg } = fixture();
  session.mockResolvedValueOnce(null);
  await expect(service.reportPreview(user, "s")).rejects.toMatchObject({
    status: 404,
  });
  consume.mockResolvedValueOnce({ allowed: false });
  await expect(service.reportPreview(user, "s")).rejects.toMatchObject({
    status: 429,
  });
  expect(sanitizedJpeg).not.toHaveBeenCalled();
});
it("discards the image if consent is withdrawn during decoding", async () => {
  const { photo, service, sanitizedJpeg } = fixture();
  sanitizedJpeg.mockImplementationOnce(async () => {
    photo.mockResolvedValue(null);
    return Buffer.from("fixture");
  });
  await expect(service.reportPreview(user, "s")).rejects.toMatchObject({
    status: 404,
  });
});
