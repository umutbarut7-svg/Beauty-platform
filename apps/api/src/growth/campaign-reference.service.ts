/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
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

export const CAMPAIGN_CONSENT_VERSION = "CAMPAIGN_MEASUREMENT_V1";
export async function resolveCampaignReference(
  db: PrismaService,
  token: string,
  businessId: string,
  serviceId: string,
) {
  const reference = await db.growthCampaignReference.findFirst({
    where: {
      tokenHash: campaignReferenceHash(token),
      businessId,
      serviceId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      campaign: { ...activeCampaign(new Date()), categoryId: null },
      service: publicService,
    },
    select: { businessId: true, serviceId: true, campaignId: true },
  });
  if (!reference) throw new NotFoundException("Campaign target unavailable");
  return {
    businessId: reference.businessId as string,
    serviceId: reference.serviceId as string,
    campaignId: reference.campaignId as string,
    attributionStatus: "NOT_VERIFIED" as const,
  };
}
export function campaignLinksEnabled() {
  if (process.env.ORZELL_CAMPAIGN_LINKS_ENABLED !== "true")
    throw new NotFoundException("Campaign links unavailable");
}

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
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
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
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "growth:manage",
        tx,
      );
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
    return resolveCampaignReference(this.db, token, businessId, serviceId);
  }
  async options(user: AuthenticatedUser, businessId: string) {
    campaignLinksEnabled();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const rows: Array<{ id: string; name: string; endsAt: Date | null }> =
      await this.db.growthCampaign.findMany({
        where: { businessId, ...activeCampaign(new Date()), categoryId: null },
        select: { id: true, name: true, endsAt: true },
        orderBy: { id: "asc" },
        take: 101,
      });
    if (rows.length > 100) throw new BadRequestException("Campaign list limit");
    return { businessId, items: rows };
  }
  async summary(user: AuthenticatedUser, businessId: string) {
    campaignLinksEnabled();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const until = new Date(),
      since = new Date(until.getTime() - 30 * 86400000);
    const canReadRevenue = await this.permissions
      .assertBusinessAccess(user, businessId, "financial:read")
      .then(() => true)
      .catch((error: unknown) => {
        if (error instanceof ForbiddenException) return false;
        throw error;
      });
    const where = {
      businessId,
      consentVersion: CAMPAIGN_CONSENT_VERSION,
      createdAt: { gte: since, lt: until },
    };
    const [linked, completed, returning, revenue] = await this.db.$transaction(
      async (tx: PrismaService) =>
        Promise.all([
          tx.growthCampaignBooking.count({ where }),
          tx.growthCampaignBooking.count({
            where: { ...where, appointment: { status: "COMPLETED" } },
          }),
          this.campaignReturns(tx, businessId, since, until),
          canReadRevenue
            ? this.campaignRevenue(tx, businessId, since, until)
            : null,
        ] as const),
      { isolationLevel: "RepeatableRead" },
    );
    if (
      !Number.isSafeInteger(linked) ||
      !Number.isSafeInteger(completed) ||
      !Number.isSafeInteger(returning) ||
      returning < 0 ||
      returning > completed ||
      completed > linked
    )
      throw new BadRequestException("Campaign counts changed; reload");
    return {
      businessId,
      since,
      until,
      linked,
      completed,
      returning,
      revenue,
      metric: "CONSENTED_BOOKING_LINKS",
      attributionStatus: "NOT_VERIFIED",
    };
  }

  private async campaignReturns(
    tx: PrismaService,
    businessId: string,
    since: Date,
    until: Date,
  ) {
    const [row] = await tx.$queryRaw<Array<{ returning: bigint }>>`
      SELECT COUNT(*) AS "returning"
      FROM "GrowthCampaignBooking" link
      JOIN "Appointment" a ON a."businessId" = link."businessId" AND a.id = link."appointmentId"
      WHERE link."businessId" = ${businessId}
        AND link."consentVersion" = ${CAMPAIGN_CONSENT_VERSION}
        AND link."createdAt" >= ${since} AND link."createdAt" < ${until}
        AND a."status" = 'COMPLETED'
        AND EXISTS (
          SELECT 1 FROM "Appointment" history
          WHERE history."businessId" = a."businessId"
            AND (history."customerId" = a."customerId"
              OR history."businessCustomerId" = a."businessCustomerId")
            AND (history."customerId" IS NULL OR a."customerId" IS NULL OR history."customerId" = a."customerId")
            AND history."status" = 'COMPLETED' AND history.id <> a.id
            AND history."completedAt" < a."createdAt"
        )
    `;
    return Number(row?.returning);
  }

  private async campaignRevenue(
    tx: PrismaService,
    businessId: string,
    since: Date,
    until: Date,
  ) {
    const items: Array<{
      campaignId: string;
      campaignName: string;
      currency: string;
      collectedMinor: string;
      refundedMinor: string;
      netMinor: string;
    }> = await tx.$queryRawUnsafe(
      `
      SELECT campaign.id AS "campaignId", campaign.name AS "campaignName",
             charge.currency,
             SUM(charge."amountMinor")::text AS "collectedMinor",
             SUM(refunds.refunded)::text AS "refundedMinor",
             SUM(charge."amountMinor" - refunds.refunded)::text AS "netMinor"
      FROM "GrowthCampaignBooking" link
      JOIN "Appointment" appointment
        ON appointment."businessId" = link."businessId"
       AND appointment.id = link."appointmentId"
       AND appointment.status = 'COMPLETED'
      JOIN "GrowthCampaign" campaign
        ON campaign."businessId" = link."businessId" AND campaign.id = link."campaignId"
      JOIN "FinancialLedgerEntry" charge
        ON charge."businessId" = link."businessId"
       AND charge."sourceId" = link."appointmentId"
       AND charge.currency = appointment.currency
       AND charge."sourceType" IN ('APPOINTMENT', 'BOOKING')
       AND charge.type = 'CHARGE' AND charge."createdAt" < $3
      CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(refund."amountMinor"), 0) AS refunded
        FROM "RefundRecord" refund
        WHERE refund."businessId" = charge."businessId"
          AND refund."originalEntryId" = charge.id
          AND refund.currency = charge.currency AND refund."createdAt" < $3
      ) refunds
      WHERE link."businessId" = $1
        AND link."consentVersion" = $4
        AND link."createdAt" >= $2 AND link."createdAt" < $3
      GROUP BY campaign.id, campaign.name, charge.currency
      ORDER BY campaign.id, charge.currency
      LIMIT 101
    `,
      businessId,
      since,
      until,
      CAMPAIGN_CONSENT_VERSION,
    );
    return { items: items.slice(0, 100), truncated: items.length > 100 };
  }
  async withdraw(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    // Withdrawal remains possible even when campaign issuance is disabled.
    await this.db.$transaction(
      async (tx: PrismaService) => {
        const own = await tx.appointment.findFirst({
          where: {
            businessId,
            id: appointmentId,
            customer: { userId: user.id },
          },
          select: { id: true },
        });
        if (!own) throw new NotFoundException("Appointment not found");
        await tx.growthCampaignBooking.deleteMany({
          where: {
            businessId,
            appointmentId,
            appointment: { customer: { userId: user.id } },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    return { actorId: user.id, businessId, appointmentId, removed: true };
  }
  async revoke(user: AuthenticatedUser, businessId: string, token: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const result = await this.db.growthCampaignReference.updateMany({
      where: {
        tokenHash: campaignReferenceHash(token),
        businessId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    return { revoked: result.count === 1 };
  }
}
