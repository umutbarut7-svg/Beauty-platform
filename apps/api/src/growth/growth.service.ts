/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { customerRewards } from "./customer-rewards.js";
import { randomBytes } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { GlobalizationEngine } from "../globalization/globalization-engine.service.js";
import { AbuseProtectionService } from "../infrastructure/abuse-protection.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import {
  normalizeAttributionTouch,
  sameCampaignMetadata,
  type AttributionTouchInput,
} from "./attribution-touch-input.js";
import { CRM_INSIGHT_THRESHOLDS } from "../customers/segments/segments.service.js";
import { GrowthEngine } from "./growth-engine.service.js";
import type { ReferralState } from "./growth.types.js";

@Injectable()
export class GrowthService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
    private readonly abuse: AbuseProtectionService,
    private readonly engine: GrowthEngine,
    private readonly globalization: GlobalizationEngine,
  ) {}
  ownRewards(user: AuthenticatedUser, after?: string) {
    return customerRewards(this.db, user, after);
  }
  private async marketId(businessId: string) {
    const profile = await this.db.tenantGlobalizationProfile.findUnique({
      where: { businessId },
      select: { marketId: true },
    });
    if (!profile)
      throw new NotFoundException("Tenant market is not configured");
    return profile.marketId as string;
  }
  async createProgram(
    user: AuthenticatedUser,
    businessId: string,
    input: {
      key: string;
      name: string;
      categoryId?: string;
      qualificationRules: unknown;
      rewardRules: unknown;
      startsAt?: Date;
      endsAt?: Date;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const marketId = await this.marketId(businessId);
    if (input.endsAt && input.startsAt && input.endsAt <= input.startsAt)
      throw new BadRequestException("Program end must follow start");
    const result = await this.db.$transaction(async (tx: PrismaService) => {
      const program = await tx.referralProgram.create({
        data: {
          businessId,
          marketId,
          key: input.key,
          categoryId: input.categoryId,
          status:
            input.startsAt && input.startsAt > new Date()
              ? "SCHEDULED"
              : "ACTIVE",
        },
      });
      const version = await tx.referralProgramVersion.create({
        data: {
          programId: program.id,
          version: 1,
          name: input.name,
          qualificationRules: input.qualificationRules,
          rewardRules: input.rewardRules,
          effectiveFrom: input.startsAt ?? new Date(),
          effectiveTo: input.endsAt,
        },
      });
      return { ...program, version };
    });
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "growth.program_created",
      resourceType: "ReferralProgram",
      resourceId: result.id,
      result: "SUCCEEDED",
      metadata: { marketId, version: 1 },
    });
    return result;
  }
  async programs(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    return this.db.referralProgram.findMany({
      where: { businessId },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" },
    });
  }
  async generateCode(
    user: AuthenticatedUser,
    businessId: string,
    input: {
      programId: string;
      ownerType: string;
      ownerId: string;
      usageLimit?: number;
      expiresAt?: Date;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const program = await this.db.referralProgram.findFirst({
      where: {
        id: input.programId,
        businessId,
        status: { in: ["ACTIVE", "SCHEDULED"] },
      },
    });
    if (!program) throw new NotFoundException("Referral program not found");
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = this.engine.normalizeCode(randomBytes(6).toString("hex"));
      try {
        return await this.db.referralCode.create({
          data: {
            businessId,
            marketId: program.marketId,
            programId: program.id,
            code,
            ownerType: input.ownerType,
            ownerId: input.ownerId,
            usageLimit: input.usageLimit,
            expiresAt: input.expiresAt,
            linkPath: this.engine.referralPath(code),
          },
        });
      } catch (error) {
        if (attempt === 4) throw error;
      }
    }
    throw new ConflictException("Unable to allocate referral code");
  }
  async resolveCode(rawCode: string, rateKey: string, now = new Date()) {
    const limit = await this.abuse.consume(
      { scope: "GROWTH_CODE", limit: 30, windowMs: 60_000 },
      rateKey,
      now,
    );
    if (!limit.allowed) throw new NotFoundException("Referral unavailable");
    let code: string;
    try {
      code = this.engine.normalizeCode(rawCode);
    } catch {
      throw new NotFoundException("Referral unavailable");
    }
    const found = await this.db.referralCode.findUnique({
      where: { code },
      include: { program: { select: { status: true } } },
    });
    if (
      !found ||
      found.revokedAt ||
      (found.expiresAt && found.expiresAt <= now) ||
      found.program.status !== "ACTIVE" ||
      (found.usageLimit !== null && found.usageCount >= found.usageLimit)
    )
      throw new NotFoundException("Referral unavailable");
    return {
      code: found.code,
      path: this.engine.assertSafeRedirect(found.linkPath),
      marketId: found.marketId,
    };
  }
  async createReferral(
    user: AuthenticatedUser,
    businessId: string,
    input: {
      code: string;
      referredType: string;
      referredId: string;
      idempotencyKey: string;
      anonymousId?: string;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const normalizedCode = this.engine.normalizeCode(input.code);
    if (
      ![input.referredType, input.referredId, input.idempotencyKey].every(
        (value) =>
          typeof value === "string" &&
          value.trim().length > 0 &&
          value.length <= 128,
      )
    )
      throw new BadRequestException("Invalid referral identity");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify([
          "referral-redemption-event",
          businessId,
          input.idempotencyKey,
        ]),
      );
      const prior = await tx.referral.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId,
            idempotencyKey: input.idempotencyKey,
          },
        },
        include: { referralCode: { select: { code: true } } },
      });
      if (prior) {
        if (
          prior.referralCode.code !== normalizedCode ||
          prior.referredType !== input.referredType ||
          prior.referredId !== input.referredId ||
          (prior.anonymousId ?? null) !== (input.anonymousId ?? null)
        )
          throw new ConflictException("Referral replay mismatch");
        const receipt = { ...prior };
        delete receipt.referralCode;
        return receipt;
      }

      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify([
          "referral-code-redemption",
          businessId,
          normalizedCode,
        ]),
      );
      const now = new Date();
      const code = await tx.referralCode.findFirst({
        where: { code: normalizedCode, businessId },
        include: {
          program: {
            include: {
              versions: {
                where: {
                  effectiveFrom: { lte: now },
                  OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
                },
                orderBy: { version: "desc" },
                take: 1,
              },
            },
          },
        },
      });
      if (
        !code ||
        code.revokedAt ||
        (code.expiresAt && code.expiresAt <= now) ||
        code.program.businessId !== businessId ||
        code.program.marketId !== code.marketId ||
        code.program.status !== "ACTIVE" ||
        !code.program.versions[0]
      )
        throw new NotFoundException("Referral unavailable");

      const risk = this.engine.assessRisk({
        ownerId: code.ownerId,
        referredId: input.referredId,
        existingUser: false,
        codeUses: code.usageCount,
        usageLimit: code.usageLimit ?? undefined,
        conversionsLastHour: 0,
        cyclic: false,
      });
      if (risk.decision === "BLOCK")
        throw new ConflictException("Referral is not eligible");

      const reserved = await tx.referralCode.updateMany({
        where: {
          id: code.id,
          businessId,
          usageCount: code.usageCount,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          ...(code.usageLimit === null
            ? { usageLimit: null }
            : { usageLimit: { equals: code.usageLimit, gt: code.usageCount } }),
          program: { status: "ACTIVE", businessId },
        },
        data: { usageCount: { increment: 1 } },
      });
      if (reserved.count !== 1)
        throw new ConflictException("Referral code no longer available");
      const referral = await tx.referral.create({
        data: {
          businessId,
          marketId: code.marketId,
          programId: code.programId,
          programVersionId: code.program.versions[0].id,
          referralCodeId: code.id,
          referrerType: code.ownerType,
          referrerId: code.ownerId,
          referredType: input.referredType,
          referredId: input.referredId,
          anonymousId: input.anonymousId,
          state: risk.decision === "REVIEW" ? "FRAUD_REVIEW" : "CREATED",
          ruleSnapshot: {
            qualification: code.program.versions[0].qualificationRules,
            reward: code.program.versions[0].rewardRules,
          },
          idempotencyKey: input.idempotencyKey,
        },
      });
      await tx.growthRiskAssessment.create({
        data: {
          businessId,
          referralId: referral.id,
          decision: risk.decision,
          reasonCodes: risk.reasons,
        },
      });
      return referral;
    });
  }
  async transition(
    user: AuthenticatedUser,
    businessId: string,
    referralId: string,
    next: ReferralState,
    reason: string,
    idempotencyKey: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const updated = await this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `referral-transition:${businessId}:${referralId}`,
      );
      const existing = await tx.referralTransition.findUnique({
        where: { businessId_idempotencyKey: { businessId, idempotencyKey } },
      });
      if (existing)
        return tx.referral.findFirst({ where: { id: referralId, businessId } });
      const referral = await tx.referral.findFirst({
        where: { id: referralId, businessId },
      });
      if (!referral) throw new NotFoundException("Referral not found");
      this.engine.transition(referral.state as ReferralState, next);
      await tx.referralTransition.create({
        data: {
          businessId,
          referralId,
          fromState: referral.state,
          toState: next,
          reason,
          actorId: user.id,
          idempotencyKey,
        },
      });
      await tx.growthEvent.create({
        data: {
          eventId: idempotencyKey,
          businessId,
          marketId: referral.marketId,
          type: `Referral${next}`,
          subjectId: referral.referredId,
          actorId: user.id,
          correlationId: idempotencyKey,
          payload: { referralId },
        },
      });
      return tx.referral.update({
        where: { id: referral.id },
        data: { state: next },
      });
    });
    return updated;
  }
  async grantReward(
    user: AuthenticatedUser,
    businessId: string,
    referralId: string,
    input: {
      beneficiaryType: string;
      beneficiaryId: string;
      ruleKey: string;
      amountMinor: bigint;
      currency: string;
      idempotencyKey: string;
      expiresAt?: Date;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    if (
      typeof input.amountMinor !== "bigint" ||
      input.amountMinor <= 0n ||
      input.amountMinor > 9223372036854775807n ||
      ![input.ruleKey, input.idempotencyKey, input.beneficiaryId].every(
        (value) =>
          typeof value === "string" &&
          value.trim().length > 0 &&
          value.length <= 128,
      ) ||
      input.beneficiaryType !== "USER" ||
      (input.expiresAt !== undefined &&
        (!(input.expiresAt instanceof Date) ||
          !Number.isFinite(input.expiresAt.getTime())))
    )
      throw new BadRequestException("Invalid credit reward");
    const currency = this.globalization.validateCurrency(input.currency);
    const result = await this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify([
          "growth-reward-event",
          businessId,
          input.idempotencyKey,
        ]),
      );
      const existing = await tx.growthReward.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existing) {
        if (
          existing.referralId !== referralId ||
          existing.beneficiaryType !== input.beneficiaryType ||
          existing.beneficiaryId !== input.beneficiaryId ||
          existing.ruleKey !== input.ruleKey ||
          existing.type !== "CREDIT" ||
          existing.amountMinor !== input.amountMinor ||
          existing.currency !== currency ||
          (existing.expiresAt?.getTime() ?? null) !==
            (input.expiresAt?.getTime() ?? null)
        )
          throw new ConflictException("Reward replay mismatch");
        return { reward: existing, created: false };
      }
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `referral-transition:${businessId}:${referralId}`,
      );
      const referral = await tx.referral.findFirst({
        where: {
          id: referralId,
          businessId,
          state: { in: ["QUALIFIED", "CONVERTED", "REWARDED"] },
        },
      });
      if (!referral)
        throw new ConflictException("Referral is not reward eligible");
      const beneficiaryMatches =
        (referral.referrerType === "USER" &&
          referral.referrerId === input.beneficiaryId) ||
        (referral.referredType === "USER" &&
          referral.referredId === input.beneficiaryId);
      if (!beneficiaryMatches)
        throw new ConflictException(
          "Reward beneficiary is not a referral participant",
        );
      if (input.expiresAt && input.expiresAt <= new Date())
        throw new BadRequestException(
          "Reward expiration must be in the future",
        );
      const issued = await tx.growthReward.findFirst({
        where: {
          businessId,
          referralId,
          beneficiaryType: input.beneficiaryType,
          beneficiaryId: input.beneficiaryId,
          ruleKey: input.ruleKey,
        },
        select: { id: true },
      });
      if (issued)
        throw new ConflictException("Reward rule already used for beneficiary");
      const credit = await tx.financialCreditGrant.create({
        data: {
          businessId,
          userId: input.beneficiaryId,
          amountMinor: input.amountMinor,
          currency,
          sourceType: "GROWTH_REFERRAL",
          sourceId: referralId,
          expiresAt: input.expiresAt,
          idempotencyKey: `growth:${input.idempotencyKey}`,
        },
      });
      const ledger = await tx.financialLedgerEntry.create({
        data: {
          businessId,
          type: "CREDIT",
          amountMinor: input.amountMinor,
          currency,
          revenueStream: "REFERRAL_REWARD",
          sourceType: "GROWTH_REFERRAL",
          sourceId: referralId,
          idempotencyKey: `growth-ledger:${input.idempotencyKey}`,
          reason: "Referral reward",
          actorId: user.id,
          correlationId: input.idempotencyKey,
        },
      });
      const reward = await tx.growthReward.create({
        data: {
          businessId,
          referralId,
          beneficiaryType: input.beneficiaryType,
          beneficiaryId: input.beneficiaryId,
          ruleKey: input.ruleKey,
          type: "CREDIT",
          status: "GRANTED",
          amountMinor: input.amountMinor,
          currency,
          creditGrantId: credit.id,
          ledgerEntryId: ledger.id,
          idempotencyKey: input.idempotencyKey,
          grantedAt: new Date(),
          expiresAt: input.expiresAt,
        },
      });
      if (referral.state !== "REWARDED")
        await tx.referral.update({
          where: { id: referral.id },
          data: { state: "REWARDED" },
        });
      return { reward, created: true };
    });
    if (!result.created) return result.reward;
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "growth.reward_granted",
      resourceType: "GrowthReward",
      resourceId: result.reward.id,
      correlationId: input.idempotencyKey,
      result: "SUCCEEDED",
      metadata: {
        referralId,
        currency,
        amountMinor: input.amountMinor.toString(),
      },
    });
    return result.reward;
  }
  async reverseReward(
    user: AuthenticatedUser,
    businessId: string,
    rewardId: string,
    reason: string,
    idempotencyKey: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    if (
      ![reason, idempotencyKey].every(
        (value) =>
          typeof value === "string" &&
          value.trim().length > 0 &&
          value.length <= 128,
      )
    )
      throw new BadRequestException("Invalid reward reversal");
    const result = await this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify(["growth-reversal-event", businessId, idempotencyKey]),
      );
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `growth-reversal:${businessId}:${rewardId}`,
      );
      const replay = await tx.financialLedgerEntry.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId,
            idempotencyKey: `growth-reversal:${idempotencyKey}`,
          },
        },
      });
      const reward = await tx.growthReward.findFirst({
        where: { id: rewardId, businessId },
      });
      if (!reward) throw new NotFoundException("Reward not found");
      if (replay) {
        if (
          replay.sourceType !== "GROWTH_REWARD_REVERSAL" ||
          replay.sourceId !== reward.id ||
          replay.reason !== reason ||
          replay.type !== "REVERSAL" ||
          replay.reversalOfId !== reward.ledgerEntryId ||
          reward.status !== "REVERSED"
        )
          throw new ConflictException("Reward reversal replay mismatch");
        return { reward, created: false };
      }
      if (
        reward.status !== "GRANTED" ||
        !reward.ledgerEntryId ||
        reward.amountMinor === null ||
        !reward.currency
      )
        throw new ConflictException("Reward cannot be reversed");
      const original = await tx.financialLedgerEntry.findFirst({
        where: { id: reward.ledgerEntryId, businessId },
      });
      if (!original)
        throw new ConflictException("Reward ledger entry is unavailable");
      await tx.financialLedgerEntry.create({
        data: {
          businessId,
          type: "REVERSAL",
          amountMinor: -reward.amountMinor,
          currency: reward.currency,
          revenueStream: "REFERRAL_REWARD",
          sourceType: "GROWTH_REWARD_REVERSAL",
          sourceId: reward.id,
          idempotencyKey: `growth-reversal:${idempotencyKey}`,
          reason,
          actorId: user.id,
          correlationId: idempotencyKey,
          reversalOfId: original.id,
        },
      });
      await tx.referral.update({
        where: { id: reward.referralId },
        data: { state: "REVERSED" },
      });
      const updated = await tx.growthReward.update({
        where: { id: reward.id },
        data: { status: "REVERSED", reversedAt: new Date() },
      });
      return { reward: updated, created: true };
    });
    if (!result.created) return result.reward;
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "growth.reward_reversed",
      resourceType: "GrowthReward",
      resourceId: rewardId,
      correlationId: idempotencyKey,
      result: "SUCCEEDED",
      metadata: { reason },
    });
    return result.reward;
  }
  async assignExperiment(
    user: AuthenticatedUser,
    businessId: string,
    experimentId: string,
    subjectId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const experiment = await this.db.growthExperiment.findFirst({
      where: { id: experimentId, businessId, status: "RUNNING" },
      include: { variants: true },
    });
    if (!experiment) throw new NotFoundException("Experiment not found");
    const existing = await this.db.experimentAssignment.findUnique({
      where: { experimentId_subjectId: { experimentId, subjectId } },
    });
    if (existing) return existing;
    const key = this.engine.assignVariant(
      businessId,
      experimentId,
      subjectId,
      experiment.variants.map((v: { key: string; weight: number }) => ({
        key: v.key,
        weight: v.weight,
      })),
    );
    const variant = experiment.variants.find(
      (v: { key: string }) => v.key === key,
    )!;
    try {
      return await this.db.experimentAssignment.create({
        data: {
          businessId,
          experimentId,
          variantId: variant.id,
          subjectId,
          assignmentSnapshot: { key, weight: variant.weight },
        },
      });
    } catch {
      return this.db.experimentAssignment.findUnique({
        where: { experimentId_subjectId: { experimentId, subjectId } },
      });
    }
  }
  async dashboard(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    // Reuse the existing individually authorized aggregates. Each has its own
    // observed cutoff; this is not an atomic or channel-attributed funnel.
    const [attribution, bookings, cohort, retention, referrals] =
      await Promise.all([
        this.attributionSummary(user, businessId),
        this.completedBookingSummary(user, businessId),
        this.bookingCohortSummary(user, businessId),
        this.retentionSummary(user, businessId),
        this.referralLifecycleSummary(user, businessId),
      ]);
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    return { businessId, attribution, bookings, cohort, retention, referrals };
  }
  async completedBookingSummary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const until = new Date();
    const since = new Date(until.getTime() - 30 * 86_400_000);
    const rows = (await this.db.$queryRawUnsafe(
      `
      WITH recent AS (
        SELECT CASE WHEN "customerId" IS NOT NULL THEN 'account:' || "customerId" ELSE 'crm:' || "businessCustomerId" END AS "identityKey" FROM "Appointment"
        WHERE "businessId" = $1
          AND "status" = 'COMPLETED'
          AND "completedAt" >= $2 AND "completedAt" < $3
      ), recent_customers AS (
        SELECT DISTINCT "identityKey" FROM recent
      )
      SELECT (SELECT COUNT(*) FROM recent) AS bookings,
        COUNT(*) AS customers,
        COUNT(*) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM "Appointment" a
          WHERE a."businessId" = $1
            AND (CASE WHEN a."customerId" IS NOT NULL THEN 'account:' || a."customerId" ELSE 'crm:' || a."businessCustomerId" END) = recent_customers."identityKey"
            AND a."status" = 'COMPLETED'
            AND (a."completedAt" < $2 OR a."completedAt" IS NULL)
        )) AS "firstObservedCustomers"
      FROM recent_customers
    `,
      businessId,
      since,
      until,
    )) as Array<{
      bookings: bigint;
      customers: bigint;
      firstObservedCustomers: bigint;
    }>;
    const row = rows[0];
    if (!row) throw new Error("Booking summary unavailable");
    return {
      metric: "COMPLETED_BOOKINGS",
      since: since.toISOString(),
      until: until.toISOString(),
      bookings: row.bookings.toString(),
      customers: row.customers.toString(),
      firstObservedCustomers: row.firstObservedCustomers.toString(),
    };
  }
  async bookingCohortSummary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const until = new Date();
    const since = new Date(until.getTime() - 30 * 86_400_000);
    const rows = (await this.db.$queryRawUnsafe(
      `WITH cohort AS (
        SELECT CASE
          WHEN status = 'COMPLETED' AND "completedAt" >= "createdAt"
            AND "completedAt" < $3 THEN 'COMPLETED'
          WHEN status = 'CANCELLED' AND "cancelledAt" >= "createdAt"
            AND "cancelledAt" < $3 THEN 'CANCELLED'
          WHEN status = 'NO_SHOW' AND "noShowAt" >= "createdAt"
            AND "noShowAt" < $3 THEN 'NO_SHOW'
          WHEN status IN ('PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS')
            THEN 'OPEN'
          ELSE 'UNRESOLVED'
        END AS outcome
        FROM "Appointment"
        WHERE "businessId" = $1 AND "createdAt" >= $2 AND "createdAt" < $3
      )
      SELECT COUNT(*) AS total,
        COUNT(*) FILTER (WHERE outcome = 'COMPLETED') AS completed,
        COUNT(*) FILTER (WHERE outcome = 'CANCELLED') AS cancelled,
        COUNT(*) FILTER (WHERE outcome = 'NO_SHOW') AS "noShow",
        COUNT(*) FILTER (WHERE outcome = 'OPEN') AS open,
        COUNT(*) FILTER (WHERE outcome = 'UNRESOLVED') AS unresolved
      FROM cohort`,
      businessId,
      since,
      until,
    )) as Array<{
      total: bigint;
      completed: bigint;
      cancelled: bigint;
      noShow: bigint;
      open: bigint;
      unresolved: bigint;
    }>;
    const row = rows[0];
    if (!row) throw new Error("Booking cohort unavailable");
    const counts = [
      row.completed,
      row.cancelled,
      row.noShow,
      row.open,
      row.unresolved,
    ];
    if (
      counts.some((count) => count < 0n) ||
      counts.reduce((sum, count) => sum + count, 0n) !== row.total
    )
      throw new Error("Booking cohort counts inconsistent");

    return {
      metric: "CREATED_BOOKING_COHORT_CURRENT_OUTCOME",
      since: since.toISOString(),
      until: until.toISOString(),
      total: row.total.toString(),
      completed: row.completed.toString(),
      cancelled: row.cancelled.toString(),
      noShow: row.noShow.toString(),
      open: row.open.toString(),
      unresolved: row.unresolved.toString(),
      dataState:
        row.total === 0n
          ? "NO_OBSERVED_BOOKINGS"
          : row.unresolved > 0n
            ? "REVIEW_REQUIRED"
            : "OBSERVED",
      // An immature cohort is not a final conversion rate. No source or
      // revenue is attributed from a booking record alone.
      channelAttribution: "NOT_VERIFIED",
    };
  }
  async retentionSummary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const until = new Date();
    const boundary = new Date(until.getTime() - 30 * 86_400_000);
    const since = new Date(boundary.getTime() - 30 * 86_400_000);
    const rows = (await this.db.$queryRawUnsafe(
      `
      WITH prior AS (
        SELECT DISTINCT CASE WHEN "customerId" IS NOT NULL THEN 'account:' || "customerId" ELSE 'crm:' || "businessCustomerId" END AS "identityKey" FROM "Appointment"
        WHERE "businessId" = $1 AND "status" = 'COMPLETED'
          AND "completedAt" >= $2 AND "completedAt" < $3
      ), current_period AS (
        SELECT DISTINCT CASE WHEN "customerId" IS NOT NULL THEN 'account:' || "customerId" ELSE 'crm:' || "businessCustomerId" END AS "identityKey" FROM "Appointment"
        WHERE "businessId" = $1 AND "status" = 'COMPLETED'
          AND "completedAt" >= $3 AND "completedAt" < $4
      )
      SELECT COUNT(*) AS cohort, COUNT(current_period."identityKey") AS returned
      FROM prior LEFT JOIN current_period USING ("identityKey")
    `,
      businessId,
      since,
      boundary,
      until,
    )) as Array<{ cohort: bigint; returned: bigint }>;
    const row = rows[0];
    if (!row) throw new Error("Retention summary unavailable");
    return {
      metric: "ADJACENT_PERIOD_REPEAT_CUSTOMERS",
      since: since.toISOString(),
      boundary: boundary.toISOString(),
      until: until.toISOString(),
      cohort: row.cohort.toString(),
      returned: row.returned.toString(),
      notReturnedInWindow: (row.cohort - row.returned).toString(),
    };
  }
  async recoveryCandidates(user: AuthenticatedUser, businessId: string) {
    await Promise.all([
      this.permissions.assertBusinessAccess(user, businessId, "growth:read"),
      this.permissions.assertBusinessAccess(user, businessId, "customer:read"),
    ]);
    const now = new Date();
    const { atRiskDays, lostDays } = CRM_INSIGHT_THRESHOLDS;
    const boundary = new Date(now.getTime() - atRiskDays * 86_400_000);
    const since = new Date(now.getTime() - lostDays * 86_400_000);
    const rows = await this.db.$queryRaw<
      Array<{
        id: string;
        firstName: string | null;
        lastName: string | null;
        serviceName: string;
        lastVisitAt: Date;
      }>
    >`
      WITH last_visits AS (
        SELECT DISTINCT ON (a."businessCustomerId") a."businessCustomerId", a."serviceId", a."completedAt"
        FROM "Appointment" a
        WHERE a."businessId" = ${businessId}
          AND a."businessCustomerId" IS NOT NULL AND a."status" = 'COMPLETED'
          AND a."completedAt" > ${since} AND a."completedAt" <= ${boundary}
        ORDER BY a."businessCustomerId", a."completedAt" DESC, a.id DESC
      )
      SELECT c.id, c."firstName", c."lastName", s.name AS "serviceName", v."completedAt" AS "lastVisitAt"
      FROM last_visits v
      JOIN "BusinessCustomer" c ON c."businessId" = ${businessId} AND c.id = v."businessCustomerId"
      JOIN "Service" s ON s."businessId" = c."businessId" AND s.id = v."serviceId"
      WHERE c."archivedAt" IS NULL AND c."mergedIntoId" IS NULL
        AND c."marketingConsent" AND (c."emailConsent" OR c."smsConsent")
        AND NOT EXISTS (
          SELECT 1 FROM "Appointment" a
          WHERE a."businessId" = c."businessId"
            AND (a."businessCustomerId" = c.id OR a."customerId" = c."userCustomerId")
            AND ((a."status" = 'COMPLETED' AND a."completedAt" > ${boundary})
              OR (a."status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS') AND a."endsAt" > ${now}))
        )
      ORDER BY v."completedAt" DESC, c.id
      LIMIT 21
    `;
    return { businessId, items: rows.slice(0, 20), hasMore: rows.length > 20 };
  }
  async referralLifecycleSummary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const until = new Date();
    const since = new Date(until.getTime() - 30 * 86_400_000);
    const rows = await this.db.referral.groupBy({
      by: ["state"],
      where: { businessId, createdAt: { gte: since, lt: until } },
      _count: { _all: true },
      orderBy: { state: "asc" },
    });
    return {
      metric: "REFERRAL_RECORD_CURRENT_STATE",
      since: since.toISOString(),
      until: until.toISOString(),
      total: rows.reduce(
        (sum: number, row: { _count: { _all: number } }) =>
          sum + row._count._all,
        0,
      ),
      states: rows.map((row: { state: string; _count: { _all: number } }) => ({
        state: row.state,
        count: row._count._all,
      })),
    };
  }
  async attributionSummary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:read",
    );
    const until = new Date();
    const since = new Date(until.getTime() - 30 * 86_400_000);
    const rows = await this.db.attributionTouch.groupBy({
      by: ["source"],
      where: { businessId, occurredAt: { gte: since, lt: until } },
      _count: { _all: true },
      orderBy: [{ _count: { source: "desc" } }, { source: "asc" }],
      take: 51,
    });
    const identified = (await this.db.$queryRawUnsafe(
      `
      SELECT "source", COUNT(DISTINCT "subjectId") AS subjects
      FROM "AttributionTouch"
      WHERE "businessId" = $1
        AND "occurredAt" >= $2
        AND "occurredAt" < $3
        AND "subjectId" IS NOT NULL
        AND "subjectId" <> ''
      GROUP BY "source"
      ORDER BY subjects DESC, "source" ASC
      LIMIT 51
    `,
      businessId,
      since,
      until,
    )) as Array<{ source: string; subjects: bigint }>;
    return {
      identifiedSubjectsBySource: identified.slice(0, 50).map((row) => ({
        source: row.source,
        subjects: row.subjects.toString(),
      })),
      identifiedSubjectsTruncated: identified.length > 50,
      since: since.toISOString(),
      until: until.toISOString(),
      metric: "ATTRIBUTION_TOUCHES",
      truncated: rows.length > 50,
      sources: rows
        .slice(0, 50)
        .map((row: { source: string; _count: { _all: number } }) => ({
          source: row.source,
          touches: row._count._all,
        })),
    };
  }
  async recordAttribution(
    user: AuthenticatedUser,
    businessId: string,
    input: AttributionTouchInput,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    let touch;
    try {
      touch = normalizeAttributionTouch(input);
    } catch {
      throw new BadRequestException("Invalid attribution touch");
    }
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify(["attribution-touch", businessId, touch.touchId]),
      );
      const previous = await tx.attributionTouch.findUnique({
        where: {
          businessId_touchId: { businessId, touchId: touch.touchId },
        },
      });
      if (previous) {
        if (
          previous.anonymousId !== touch.anonymousId ||
          (previous.subjectId !== touch.subjectId &&
            !(touch.subjectId === null && touch.anonymousId !== null)) ||
          previous.source !== touch.source ||
          previous.model !== touch.model ||
          !sameCampaignMetadata(previous.utm, touch.utm)
        )
          throw new ConflictException("Attribution touch replay mismatch");
        return previous;
      }
      const profile = await tx.tenantGlobalizationProfile.findUnique({
        where: { businessId },
        select: { marketId: true },
      });
      if (!profile)
        throw new NotFoundException("Tenant market is not configured");
      return tx.attributionTouch.create({
        data: { businessId, marketId: profile.marketId, ...touch },
      });
    });
  }
  async mergeAttribution(
    user: AuthenticatedUser,
    businessId: string,
    anonymousId: string,
    subjectId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    if (!anonymousId || !subjectId)
      throw new BadRequestException("Both identities are required");
    return this.db.attributionTouch.updateMany({
      where: { businessId, anonymousId, subjectId: null },
      data: { subjectId },
    });
  }
  async progressChallenge(
    user: AuthenticatedUser,
    businessId: string,
    challengeId: string,
    subjectId: string,
    eventId: string,
    increment: number,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `challenge:${businessId}:${challengeId}:${subjectId}`,
      );
      const challenge = await tx.growthChallenge.findFirst({
        where: {
          id: challengeId,
          businessId,
          status: "ACTIVE",
          startsAt: { lte: new Date() },
          endsAt: { gt: new Date() },
        },
      });
      if (!challenge) throw new NotFoundException("Challenge not found");
      const prior = await tx.challengeProgressEvent.findUnique({
        where: { eventId },
      });
      if (prior)
        return tx.challengeProgress.findUnique({
          where: { id: prior.progressId },
        });
      const progress = await tx.challengeProgress.upsert({
        where: { challengeId_subjectId: { challengeId, subjectId } },
        create: {
          businessId,
          challengeId,
          subjectId,
          progress: Math.min(increment, challenge.target),
          completedAt: increment >= challenge.target ? new Date() : null,
        },
        update: { progress: { increment } },
      });
      const capped =
        progress.progress > challenge.target
          ? await tx.challengeProgress.update({
              where: { id: progress.id },
              data: {
                progress: challenge.target,
                completedAt: progress.completedAt ?? new Date(),
              },
            })
          : progress;
      await tx.challengeProgressEvent.create({
        data: { progressId: capped.id, eventId, increment },
      });
      return capped;
    });
  }
}
