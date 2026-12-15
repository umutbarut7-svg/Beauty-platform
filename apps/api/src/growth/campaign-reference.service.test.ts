import { describe, expect, it, vi } from "vitest";
import { ForbiddenException } from "@nestjs/common";
import {
  CampaignReferenceService,
  campaignReferenceHash,
} from "./campaign-reference.service.js";

const user = { id: "owner", role: "BUSINESS_OWNER" } as const;
const token = Buffer.alloc(32, 1).toString("base64url");
function setup() {
  const db = {
    growthCampaignBooking: { count: vi.fn().mockResolvedValue(0) },
    $queryRaw: vi.fn().mockResolvedValue([{ returning: 0n }]),
    $queryRawUnsafe: vi.fn(),
    growthCampaign: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ id: "c", endsAt: null, categoryId: null }),
    },
    service: { findFirst: vi.fn().mockResolvedValue({ id: "s" }) },
    growthCampaignReference: {
      create: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(db),
    ),
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  return {
    db,
    permissions,
    service: new CampaignReferenceService(db as never, permissions as never),
  };
}

describe("opaque campaign references", () => {
  it("keeps consented booking counts available without granting access to the financial query", async () => {
    const { db, service, permissions } = setup();
    permissions.assertBusinessAccess.mockImplementation(
      async (_user, _business, permission) => {
        if (permission === "financial:read") throw new ForbiddenException();
      },
    );
    vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "true");
    try {
      await expect(service.summary(user as never, "b")).resolves.toMatchObject({
        linked: 0,
        completed: 0,
        returning: 0,
        revenue: null,
      });
      expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
      expect(db.growthCampaignBooking.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            businessId: "b",
            consentVersion: "CAMPAIGN_MEASUREMENT_V1",
          }),
        }),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("stores only a digest of a random token and exact target", async () => {
    const { db, service, permissions } = setup();
    const expiresAt = new Date(Date.now() + 60_000);
    const issued = await service.issue(user as never, "b", "c", "s", expiresAt);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(db.growthCampaignReference.create).toHaveBeenCalledWith({
      data: {
        tokenHash: campaignReferenceHash(issued.token),
        businessId: "b",
        campaignId: "c",
        serviceId: "s",
        expiresAt,
        createdAt: expect.any(Date),
      },
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "b",
      "growth:manage",
    );
  });

  it("rejects expired or excessive reference lifetimes", async () => {
    const { db, service } = setup();
    for (const expiresAt of [
      new Date(0),
      new Date(Date.now() + 31 * 86_400_000),
    ]) {
      await expect(
        service.issue(user as never, "b", "c", "s", expiresAt),
      ).rejects.toThrow("Invalid campaign reference expiry");
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects unavailable targets", async () => {
    const { db, service } = setup();
    db.service.findFirst.mockResolvedValue(null);
    await expect(
      service.issue(
        user as never,
        "b",
        "c",
        "s",
        new Date(Date.now() + 60_000),
      ),
    ).rejects.toThrow("Campaign target unavailable");
    expect(db.growthCampaignReference.create).not.toHaveBeenCalled();
  });

  it("resolves only a live exact target without tracking side effects", async () => {
    const { db, service } = setup();
    db.growthCampaignReference.findFirst.mockResolvedValue({
      businessId: "b",
      campaignId: "c",
      serviceId: "s",
    });
    expect(await service.resolve(token, "b", "s")).toEqual({
      businessId: "b",
      campaignId: "c",
      serviceId: "s",
      attributionStatus: "NOT_VERIFIED",
    });
    expect(db.growthCampaignReference.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: "b",
          serviceId: "s",
          tokenHash: campaignReferenceHash(token),
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
          campaign: expect.objectContaining({
            status: "ACTIVE",
            categoryId: null,
          }),
          service: expect.objectContaining({
            isBookable: true,
            isActive: true,
          }),
        }),
      }),
    );
    expect(db.growthCampaignReference.create).not.toHaveBeenCalled();
    expect(db.growthCampaignReference.updateMany).not.toHaveBeenCalled();
  });

  it("rejects unknown or malformed references", async () => {
    const { db, service } = setup();
    await expect(service.resolve("bad", "b", "s")).rejects.toThrow(
      "Invalid campaign reference",
    );
    expect(db.growthCampaignReference.findFirst).not.toHaveBeenCalled();
    db.growthCampaignReference.findFirst.mockResolvedValue(null);
    await expect(service.resolve(token, "other", "s")).rejects.toThrow(
      "Campaign target unavailable",
    );
  });

  it("scopes revocation to the authorized tenant", async () => {
    const { db, service, permissions } = setup();
    db.growthCampaignReference.updateMany.mockResolvedValue({ count: 1 });
    expect(await service.revoke(user as never, "b", token)).toEqual({
      revoked: true,
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "b",
      "growth:manage",
    );
    expect(db.growthCampaignReference.updateMany).toHaveBeenCalledWith({
      where: {
        tokenHash: campaignReferenceHash(token),
        businessId: "b",
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
