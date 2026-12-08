/* eslint-disable @typescript-eslint/consistent-type-imports */
import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";

export function campaignReferenceHash(token: string): string {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    Buffer.from(token, "base64url").toString("base64url") !== token
  )
    throw new BadRequestException("Invalid campaign reference");
  return createHash("sha256").update(token).digest("hex");
}

function activeCampaign(now: Date) {
  return {
    status: "ACTIVE",
    AND: [
      { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    ],
  };
}

const publicService = {
  isActive: true,
  isBookable: true,
  business: { isPublic: true, status: "ACTIVE" },
  category: { isActive: true },
};

// Internal only: resolution is read-only and does not grant consent, identify
// a visitor, create an appointment, or record a conversion or revenue.
@Injectable()
export class CampaignReferenceService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  async issue(
    user: AuthenticatedUser,
    businessId: string,
    campaignId: string,
    serviceId: string,
    expiresAt: Date,
  ) {
    await this.permissions.assertBusinessAccess(user, businessId, "growth:manage");
    const now = new Date();
    if (
      !(expiresAt instanceof Date) ||
      !Number.isFinite(expiresAt.getTime()) ||
      expiresAt <= now ||
      expiresAt.getTime() - now.getTime() > 30 * 86_400_000
    )
      throw new BadRequestException("Invalid campaign reference expiry");

    const token = randomBytes(32).toString("base64url");
    await this.db.$transaction(async (tx: PrismaService) => {
      const campaign = await tx.growthCampaign.findFirst({
        where: { id: campaignId, businessId, ...activeCampaign(now) },
        select: { id: true, endsAt: true, categoryId: true },
      });
      const service = await tx.service.findFirst({
        where: { id: serviceId, businessId, ...publicService },
        select: { id: true },
      });
      if (
        !campaign ||
        !service ||
        // Category identity mapping has not been verified; deny scoped campaigns
        // until the canonical category contract is integrated.
        campaign.categoryId !== null ||
        (campaign.endsAt && expiresAt > campaign.endsAt)
      )
        throw new NotFoundException("Campaign target unavailable");
      await tx.growthCampaignReference.create({
        data: {
          tokenHash: campaignReferenceHash(token),
          businessId,
          campaignId,
          serviceId,
          expiresAt,
          createdAt: now,
        },
      });
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  async resolve(token: string, businessId: string, serviceId: string) {
    const now = new Date();
    const reference = await this.db.growthCampaignReference.findFirst({
      where: {
        tokenHash: campaignReferenceHash(token),
        businessId,
        serviceId,
        revokedAt: null,
        expiresAt: { gt: now },
        campaign: { ...activeCampaign(now), categoryId: null },
        service: publicService,
      },
      select: { businessId: true, serviceId: true, campaignId: true },
    });
    if (!reference) throw new NotFoundException("Campaign target unavailable");
    return { ...reference, attributionStatus: "NOT_VERIFIED" as const };
  }

  async revoke(user: AuthenticatedUser, businessId: string, token: string) {
    await this.permissions.assertBusinessAccess(user, businessId, "growth:manage");
    const result = await this.db.growthCampaignReference.updateMany({
      where: { tokenHash: campaignReferenceHash(token), businessId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: result.count === 1 };
  }
}
