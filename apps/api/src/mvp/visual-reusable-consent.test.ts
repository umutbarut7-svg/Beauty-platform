import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { REUSABLE_VISUAL_NOTICE } from "@beauty-platform/types";
import { VisualService } from "./visual.service.js";

afterEach(() => vi.unstubAllEnvs());
const owner = { id: "owner" } as never;
const notice = "Synthetic fixture. " + REUSABLE_VISUAL_NOTICE;
const version = "review-v2";
const expiresAt = new Date(Date.now() + 3600000);
const grant = {
  id: "grant",
  area: "HAIR",
  expiresAt,
  policyVersion: version,
  reusable: true,
};
function fixture() {
  for (const [key, value] of Object.entries({
    STAGE33_MVP_ENABLED: "true",
    MVP_PHOTO_POLICY_REVIEWED: "true",
    MVP_PHOTO_POLICY_VERSION: version,
    MVP_PHOTO_NOTICE: notice,
    MVP_PHOTO_RETENTION_HOURS: "24",
    MVP_PHOTO_AUDIT_RETENTION_DAYS: "30",
  }))
    vi.stubEnv(key, value);
  const db = {
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback(db),
    ),
    $queryRawUnsafe: vi.fn(),
    accountDeletionRequest: { findUnique: vi.fn().mockResolvedValue(null) },
    mvpPhotoConsent: {
      findFirst: vi.fn().mockResolvedValue(grant),
      create: vi.fn(),
    },
    mvpPhoto: {
      findFirst: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    mvpPrivacyEvent: { create: vi.fn() },
  };
  const storage = { assertPrivateBucket: vi.fn() };
  const service = new VisualService(
    db as never,
    storage as never,
    {} as never,
    {} as never,
    {} as never,
  );
  vi.spyOn(service, "capability").mockReturnValue({
    available: true,
    area: "HAIR",
    policy: { version, notice, retentionHours: 24 },
    reason: "fixture",
  });
  return { db, storage, service };
}

it("selects only a current owner, area and exact notice scoped reusable grant without renewing expiry", async () => {
  const { db, service, storage } = fixture();
  expect(await service.currentConsent(owner, "HAIR")).toEqual({
    consent: grant,
  });
  expect(db.mvpPhotoConsent.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        ownerId: "owner",
        area: "HAIR",
        purpose: "SELF_ANALYSIS",
        reusable: true,
        revokedAt: null,
        policyVersion: version,
        noticeHash: createHash("sha256").update(notice).digest("hex"),
        expiresAt: { gt: expect.any(Date), lte: expect.any(Date) },
      },
    }),
  );
  expect(storage.assertPrivateBucket).not.toHaveBeenCalled();
  expect(
    await service.consent(owner, {
      area: "HAIR",
      policyVersion: version,
      accepted: true,
      reusable: true,
      acceptedNotice: notice,
    }),
  ).toEqual(grant);
  expect(db.mvpPhotoConsent.create).not.toHaveBeenCalled();
  expect(db.mvpPrivacyEvent.create).not.toHaveBeenCalled();
  vi.stubEnv("MVP_PHOTO_NOTICE", "Old single-use policy");
  expect(await service.currentConsent(owner, "HAIR")).toEqual({
    consent: null,
  });
  await expect(
    service.consent(owner, {
      area: "HAIR",
      policyVersion: version,
      accepted: true,
      reusable: true,
      acceptedNotice: notice,
    }),
  ).rejects.toThrow("PHOTO_NOTICE_CHANGED");
});

it("does not broaden consent or create a grant without the exact newly reviewed notice", async () => {
  const { db, service } = fixture();
  const request = {
    area: "HAIR" as const,
    policyVersion: version,
    accepted: true as const,
  };
  await expect(
    service.consent(owner, { ...request, reusable: true }),
  ).rejects.toThrow("PHOTO_NOTICE_CHANGED");
  db.mvpPhotoConsent.findFirst.mockResolvedValue(null);
  db.mvpPhotoConsent.create.mockResolvedValue({
    ...grant,
    auditExpiresAt: expiresAt,
  });
  const created = await service.consent(owner, {
    ...request,
    reusable: true,
    acceptedNotice: notice,
  });
  expect(created.reusable).toBe(true);
  expect(db.mvpPhotoConsent.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        reusable: true,
        ownerId: "owner",
        area: "HAIR",
      }),
    }),
  );
  await service.consent(owner, request);
  expect(db.mvpPhotoConsent.create).toHaveBeenLastCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ reusable: false }),
    }),
  );
});

it("rejects changed single-use notice or retention before creating a grant, without changing legacy or reusable grants", async () => {
  const { db, service, storage } = fixture();
  const request = {
    area: "HAIR" as const,
    policyVersion: version,
    accepted: true as const,
    acceptedNotice: notice,
    acceptedRetentionHours: 24,
  };
  await expect(
    service.consent(owner, { ...request, acceptedNotice: "different notice" }),
  ).rejects.toThrow("PHOTO_NOTICE_CHANGED");
  await expect(
    service.consent(owner, { ...request, acceptedNotice: undefined }),
  ).rejects.toThrow("PHOTO_NOTICE_CHANGED");
  vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "48");
  await expect(service.consent(owner, request)).rejects.toThrow(
    "PHOTO_NOTICE_CHANGED",
  );
  await expect(
    service.consent(owner, { ...request, reusable: true }),
  ).rejects.toThrow("PHOTO_NOTICE_CHANGED");
  expect(db.mvpPhotoConsent.create).not.toHaveBeenCalled();
  expect(db.mvpPrivacyEvent.create).not.toHaveBeenCalled();
  expect(storage.assertPrivateBucket).not.toHaveBeenCalled();
  vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "24");
  db.mvpPhotoConsent.create.mockResolvedValue({
    ...grant,
    reusable: false,
    auditExpiresAt: expiresAt,
  });
  await service.consent(owner, request);
  expect(db.mvpPhotoConsent.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        reusable: false,
        noticeHash: createHash("sha256").update(notice).digest("hex"),
      }),
    }),
  );
});

it("discards an unused owned photo without revoking its shared grant, preserving sessions or passport links", async () => {
  const { db, service } = fixture();
  const photo = {
    id: "photo",
    revokedAt: null,
    deletedAt: null,
    consent: { reusable: true, auditExpiresAt: expiresAt },
    analyses: [],
    passportLink: null,
  };
  db.mvpPhoto.findFirst.mockResolvedValue(photo);
  expect(await service.discardUnusedPhoto(owner, "photo")).toEqual({
    status: "REVOKED",
    physicalErasure: "PENDING_WORKER",
  });
  expect(db.mvpPhoto.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "photo", ownerId: "owner" } }),
  );
  expect(db.mvpPhoto.updateMany).toHaveBeenCalledWith({
    where: { id: "photo", ownerId: "owner", revokedAt: null, deletedAt: null },
    data: { revokedAt: expect.any(Date) },
  });
  for (const linked of [
    { ...photo, analyses: [{ id: "session" }] },
    { ...photo, passportLink: { photoId: "photo" } },
  ]) {
    db.mvpPhoto.findFirst.mockResolvedValue(linked);
    expect(await service.discardUnusedPhoto(owner, "photo")).toEqual({
      status: "LINKED",
    });
  }
  db.mvpPhoto.findFirst.mockResolvedValue(null);
  await expect(service.discardUnusedPhoto(owner, "other")).rejects.toThrow(
    "PHOTO_UNAVAILABLE",
  );
  expect(db.mvpPhoto.updateMany).toHaveBeenCalledTimes(1);
});
