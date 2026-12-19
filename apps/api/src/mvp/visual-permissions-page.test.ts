import { expect, it, vi } from "vitest";
import { VisualService } from "./visual.service.js";

const owner = { id: "owner" } as never;
const createdAt = new Date("2025-01-01T00:00:00Z");
function fixture() {
  const db = {
    mvpPhotoConsent: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  };
  const storage = { assertPrivateBucket: vi.fn() };
  const service = new VisualService(
    db as never,
    storage as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const capability = vi.spyOn(service, "capability");
  return { db, storage, service, capability };
}
function rows(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: "grant-" + String(99 - i),
    area: "HAIR",
    purpose: i === 0 ? "DESIRED_LOOK" : "SELF_ANALYSIS",
    reusable: i !== 0,
    createdAt,
    expiresAt: new Date("2030-01-01T00:00:00Z"),
  }));
}

it("lists more than 50 owner-scoped live permissions without checking the provider or revealing photo metadata", async () => {
  const { service, db, storage, capability } = fixture();
  const grants = rows(51);
  db.mvpPhotoConsent.findMany.mockResolvedValue(grants);
  expect(await service.consentsPage(owner, "HAIR")).toEqual({
    area: "HAIR",
    items: grants.slice(0, 50),
    nextCursor: grants[49]!.id,
  });
  expect(db.mvpPhotoConsent.findMany).toHaveBeenCalledExactlyOnceWith({
    where: {
      ownerId: "owner",
      area: "HAIR",
      revokedAt: null,
      expiresAt: { gt: expect.any(Date) },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 51,
    select: {
      id: true,
      area: true,
      purpose: true,
      reusable: true,
      createdAt: true,
      expiresAt: true,
    },
  });
  expect(db.mvpPhotoConsent.findFirst).not.toHaveBeenCalled();
  expect(capability).not.toHaveBeenCalled();
  expect(storage.assertPrivateBucket).not.toHaveBeenCalled();
});

it("anchors the next page to the owner's exact area, even if that anchor is now revoked or expired", async () => {
  const { db, service } = fixture();
  db.mvpPhotoConsent.findFirst.mockResolvedValue({ id: "grant-50", createdAt });
  db.mvpPhotoConsent.findMany.mockResolvedValue([]);
  expect(await service.consentsPage(owner, "SKIN", "grant-50")).toEqual({
    area: "SKIN",
    items: [],
    nextCursor: null,
  });
  expect(db.mvpPhotoConsent.findFirst).toHaveBeenCalledExactlyOnceWith({
    where: { id: "grant-50", ownerId: "owner", area: "SKIN" },
    select: { id: true, createdAt: true },
  });
  expect(db.mvpPhotoConsent.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        ownerId: "owner",
        area: "SKIN",
        revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
        OR: [
          { createdAt: { lt: createdAt } },
          { createdAt, id: { lt: "grant-50" } },
        ],
      },
    }),
  );
});

it("rejects malformed and foreign-area/account anchors before listing permissions", async () => {
  const { db, service } = fixture();
  await expect(service.consentsPage(owner, "NAIL", "../x")).rejects.toThrow(
    "PHOTO_CONSENT_CURSOR_INVALID",
  );
  expect(db.mvpPhotoConsent.findFirst).not.toHaveBeenCalled();
  db.mvpPhotoConsent.findFirst.mockResolvedValue(null);
  await expect(service.consentsPage(owner, "NAIL", "foreign")).rejects.toThrow(
    "PHOTO_CONSENT_CURSOR_UNAVAILABLE",
  );
  expect(db.mvpPhotoConsent.findMany).not.toHaveBeenCalled();
});
