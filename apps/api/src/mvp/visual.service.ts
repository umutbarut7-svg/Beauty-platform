import {
  REUSABLE_VISUAL_NOTICE,
  DESIRED_LOOK_NOTICE,
  DESIRED_LOOK_COMPARISON_NOTICE,
  readDesiredLookComparison,
  type DesiredLookComparisonCapability,
  type DesiredLookComparisonReceipt,
  type DesiredLookPhotoCapability,
  type DesiredLookDraftReceipt,
  type DesiredLookPhotoPreview,
  type VisualPhotoPurpose,
  type VisualArea,
} from "@beauty-platform/types";
import { Prisma } from "@prisma/client";
/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  HttpException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { PrismaService } from "../database/prisma.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import { AbuseProtectionService } from "../infrastructure/abuse-protection.service.js";
import { requestContext } from "../infrastructure/request-context.js";
import { AISafetyEngine } from "../ai/ai-safety.service.js";
import {
  OpenAiBeautyProvider,
  validateVisualPlan,
  type VisualPlan,
} from "./providers/openai-beauty.provider.js";
import {
  PrivatePhotoStore,
  storageConfigured,
} from "./providers/private-photo-store.js";
import {
  assertMvpEnabled,
  configuredInteger,
  photoPolicy,
  targetPhotoPolicy,
  targetComparisonPolicy,
  visionConfigured,
  visionModel,
} from "./providers/provider-config.js";
import {
  providerCostContext,
  desiredLookCostContext,
} from "./providers/provider-cost-context.js";
import {
  loadVisualReference,
  selectAppearanceReference,
} from "./providers/visual-reference-library.js";
import type {
  PhotoConsentDto,
  TargetPhotoConsentDto,
  DesiredLookDraftDto,
  DesiredLookCompareDto,
  VisualSessionDto,
} from "./visual.dto.js";

type VisualSessionSummaryRow = {
  id: string;
  status: string;
  expiresAt: Date;
  createdAt: Date;
  intent: string;
  target: string;
  photo: { consentId: string };
};

function isArea(value: unknown): value is VisualArea {
  return value === "HAIR" || value === "SKIN" || value === "NAIL";
}
function requireArea(value: unknown): VisualArea {
  if (!isArea(value)) throw new BadRequestException("UNSUPPORTED_VISUAL_AREA");
  return value;
}
export function consentPolicy(
  policy: NonNullable<ReturnType<typeof photoPolicy>>,
  area: VisualArea = "HAIR",
  purpose: VisualPhotoPurpose = "SELF_ANALYSIS",
) {
  return {
    area,
    purpose,
    policyVersion: policy.version,
    noticeHash: createHash("sha256").update(policy.notice).digest("hex"),
  };
}

function uploadableConsent(
  policy: NonNullable<ReturnType<typeof photoPolicy>>,
) {
  return {
    OR: [
      { reusable: false },
      ...(policy.notice.includes(REUSABLE_VISUAL_NOTICE)
        ? [
            {
              reusable: true,
              expiresAt: {
                lte: new Date(Date.now() + policy.retentionHours * 3600000),
              },
            },
          ]
        : []),
    ],
  };
}

export const visualProjection = {
  attempts: true,
  id: true,
  status: true,
  output: true,
  provider: true,
  model: true,
  expiresAt: true,
};
@Injectable()
export class MvpExternalGuard {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly abuse: AbuseProtectionService,
    private readonly safety: AISafetyEngine,
  ) {}
  assertOutput(input: unknown) {
    if (!this.safety.evaluate(input).allowed)
      throw new ServiceUnavailableException("AI_OUTPUT_REQUIRES_REVIEW");
  }
  async assertEnabled(agentType: string, businessId?: string) {
    if (
      await this.db.aIKillSwitch.findFirst({
        where: {
          enabled: true,
          OR: [
            { businessId: null, scope: "GLOBAL", target: "*" },
            { businessId: null, scope: "AGENT_TYPE", target: agentType },
            ...(businessId
              ? [
                  { businessId, scope: "TENANT" as const, target: businessId },
                  {
                    businessId,
                    scope: "AGENT_TYPE" as const,
                    target: agentType,
                  },
                ]
              : []),
          ],
        },
      })
    )
      throw new ServiceUnavailableException("AI_CAPABILITY_DISABLED");
  }
  async consume(
    ownerId: string,
    input: unknown,
    agentType = "MVP_VISUAL",
    businessId?: string,
  ) {
    assertMvpEnabled();
    if (!this.safety.evaluate(input).allowed)
      throw new BadRequestException("AI_INPUT_REQUIRES_REVIEW");
    await this.assertEnabled(agentType, businessId);
    const rejectLimit = (scope: "global-day" | "user-minute" | "user-day") => {
      const operation = agentType === "MVP_SEMANTIC" ? "semantic" : "visual";
      Logger.warn(
        `AI_USAGE_LIMIT_REACHED ${operation} ${scope}`,
        "MvpExternalGuard",
      );
      throw new HttpException("AI_USAGE_LIMIT_REACHED", 429);
    };
    const daily = configuredInteger("MVP_AI_DAILY_REQUEST_LIMIT", 1, 100);
    const globalDaily = configuredInteger(
      "MVP_AI_GLOBAL_DAILY_REQUEST_LIMIT",
      1,
      10000,
    );
    // Only admitted requests reserve provider capacity across all three windows.
    await this.db.$transaction(async (tx: PrismaService) => {
      const now = new Date();
      if (
        !(
          await this.abuse.consume(
            { scope: "ENDPOINT", limit: globalDaily, windowMs: 86400000 },
            "mvp-external-global",
            now,
            tx,
          )
        ).allowed
      )
        rejectLimit("global-day");
      for (const policy of [
        { limit: 5, windowMs: 60000 },
        { limit: daily, windowMs: 86400000 },
      ]) {
        if (
          !(
            await this.abuse.consume(
              { scope: "AI_USER", ...policy },
              `mvp-external:${policy.windowMs}:${ownerId}`,
              now,
              tx,
            )
          ).allowed
        )
          rejectLimit(policy.windowMs === 60000 ? "user-minute" : "user-day");
      }
    });
  }
}

@Injectable()
export class VisualService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly storage: PrivatePhotoStore,
    private readonly ai: OpenAiBeautyProvider,
    private readonly guard: MvpExternalGuard,
    private readonly abuse: AbuseProtectionService,
  ) {}
  capability(area: unknown = "HAIR") {
    if (!isArea(area))
      return {
        area: null,
        available: false,
        policy: null,
        reason: "UNSUPPORTED_VISUAL_AREA",
      };
    const policy = photoPolicy(area);
    let costConfigured = false;
    if (visionConfigured(area)) {
      try {
        providerCostContext(
          "responses",
          visionModel(area)!,
          { actorId: "readiness" },
          area,
        );
        costConfigured = true;
      } catch {
        // Do not disclose configuration or collect photos without admission.
      }
    }
    const available =
      process.env.STAGE33_MVP_ENABLED === "true" &&
      Boolean(policy) &&
      storageConfigured() &&
      visionConfigured(area) &&
      costConfigured &&
      this.ai.canRequest("responses", area);
    // New areas have their own reviewed policy and independent injected-test
    // provider contract; production Responses remains disabled in the provider.
    if (area !== "HAIR" && !available)
      return {
        area,
        available: false,
        policy: null,
        reason: area + "_PROVIDER_ACCEPTANCE_REQUIRED",
      };
    return {
      area,
      available,
      policy:
        available && policy
          ? {
              version: policy.version,
              notice: policy.notice,
              retentionHours: policy.retentionHours,
            }
          : null,
      reason: !policy
        ? "REVIEWED_PHOTO_POLICY_REQUIRED"
        : !storageConfigured()
          ? "PRIVATE_STORAGE_REQUIRED"
          : !visionConfigured(area)
            ? "VISION_PROVIDER_REQUIRED"
            : !costConfigured || !this.ai.canRequest("responses", area)
              ? "AI_COST_ADMISSION_REQUIRED"
              : "RUNTIME_PROBE_REQUIRED",
    };
  }
  capabilities() {
    // This only reads configuration and provider admission readiness. It never
    // starts a provider request, accesses a photo, creates consent or incurs cost.
    return {
      items: (["HAIR", "SKIN", "NAIL"] as const).map((area) =>
        this.capability(area),
      ),
    };
  }
  private enabled(area: VisualArea = "HAIR") {
    assertMvpEnabled();
    const policy = photoPolicy(area);
    if (!policy || !this.capability(area).available)
      throw new ServiceUnavailableException("VISUAL_WORKFLOW_UNAVAILABLE");
    return policy;
  }
  targetCapability(requested: unknown = "HAIR"): DesiredLookPhotoCapability {
    const area = isArea(requested) ? requested : null;
    const policy = area ? targetPhotoPolicy(area) : null;
    const available =
      !!area &&
      process.env.MVP_DESIRED_LOOK_DRAFT_ENABLED === "true" &&
      !!policy?.notice.includes(DESIRED_LOOK_NOTICE) &&
      this.capability(area).available;
    return {
      area,
      purpose: "DESIRED_LOOK",
      available,
      policy:
        available && policy
          ? {
              version: policy.version,
              notice: policy.notice,
              retentionHours: policy.retentionHours,
            }
          : null,
      reason: available
        ? "PRIVATE_TARGET_PREVIEW_ONLY"
        : "DESIRED_LOOK_POLICY_ACCEPTANCE_REQUIRED",
      comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
    };
  }
  private enabledPhotoPurpose(area: VisualArea, purpose: VisualPhotoPurpose) {
    if (purpose === "SELF_ANALYSIS") return this.enabled(area);
    const policy = targetPhotoPolicy(area);
    if (!policy || !this.targetCapability(area).available)
      throw new ServiceUnavailableException("DESIRED_LOOK_UNAVAILABLE");
    return policy;
  }
  async targetConsent(user: AuthenticatedUser, dto: TargetPhotoConsentDto) {
    const area = requireArea(dto.area);
    const policy = this.enabledPhotoPurpose(area, "DESIRED_LOOK");
    if (
      dto.accepted !== true ||
      dto.rightsConfirmed !== true ||
      dto.policyVersion !== policy.version ||
      dto.acceptedNotice !== policy.notice ||
      (dto.acceptedRetentionHours !== undefined &&
        dto.acceptedRetentionHours !== policy.retentionHours)
    )
      throw new ConflictException("PHOTO_NOTICE_CHANGED");
    await this.storage.assertPrivateBucket();
    const row = await this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      if (
        await tx.accountDeletionRequest.findUnique({
          where: { userId: user.id },
          select: { id: true },
        })
      )
        throw new ConflictException("ACCOUNT_DELETION_PENDING");
      const consent = await tx.mvpPhotoConsent.create({
        data: {
          ownerId: user.id,
          ...consentPolicy(policy, area, "DESIRED_LOOK"),
          reusable: false,
          expiresAt: new Date(Date.now() + policy.retentionHours * 3600000),
          auditExpiresAt: new Date(Date.now() + policy.auditDays * 86400000),
        },
      });
      await this.event(
        tx,
        user.id,
        consent.id,
        "photo.target.consent.granted",
        consent.auditExpiresAt,
      );
      return consent;
    });
    return {
      id: row.id,
      area,
      purpose: "DESIRED_LOOK" as const,
      policyVersion: row.policyVersion,
      expiresAt: row.expiresAt,
    };
  }
  private lock(tx: PrismaService, ownerId: string) {
    return tx.$queryRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      `mvp-photo:${ownerId}`,
    );
  }
  private event(
    tx: PrismaService,
    ownerId: string,
    resourceId: string,
    action: string,
    expiresAt: Date,
  ) {
    return tx.mvpPrivacyEvent.create({
      data: {
        ownerId,
        resourceId,
        action,
        expiresAt,
        correlationId: requestContext.get()?.requestId ?? randomUUID(),
      },
    });
  }
  consents(user: AuthenticatedUser, requested: unknown = "HAIR") {
    const area = requireArea(requested);
    return this.db.mvpPhotoConsent.findMany({
      where: {
        ownerId: user.id,
        area,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        area: true,
        policyVersion: true,
        expiresAt: true,
        purpose: true,
      },
    });
  }
  // The permission center is independent of AI readiness and the latest
  // policy. An older, still-active grant can always be withdrawn. Keyset
  // paging is owner/area scoped even when a cursor belongs to a revoked row.
  async consentsPage(
    user: AuthenticatedUser,
    requested: unknown = "HAIR",
    after?: unknown,
  ) {
    const area = requireArea(requested);
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
    )
      throw new BadRequestException("PHOTO_CONSENT_CURSOR_INVALID");
    const anchor =
      after === undefined
        ? null
        : await this.db.mvpPhotoConsent.findFirst({
            where: { id: after, ownerId: user.id, area },
            select: { id: true, createdAt: true },
          });
    if (after !== undefined && !anchor)
      throw new NotFoundException("PHOTO_CONSENT_CURSOR_UNAVAILABLE");
    const rows = await this.db.mvpPhotoConsent.findMany({
      where: {
        ownerId: user.id,
        area,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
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
    const items = rows.slice(0, 50);
    return {
      area,
      items,
      nextCursor: rows.length > 50 ? items[items.length - 1]!.id : null,
    };
  }
  private reusableConsent(
    tx: PrismaService,
    ownerId: string,
    area: VisualArea,
    policy: NonNullable<ReturnType<typeof photoPolicy>>,
  ) {
    return tx.mvpPhotoConsent.findFirst({
      where: {
        ownerId,
        ...consentPolicy(policy, area),
        reusable: true,
        revokedAt: null,
        expiresAt: {
          gt: new Date(),
          lte: new Date(Date.now() + policy.retentionHours * 3600000),
        },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        area: true,
        policyVersion: true,
        expiresAt: true,
        reusable: true,
      },
    });
  }
  async currentConsent(user: AuthenticatedUser, requested: unknown = "HAIR") {
    const area = requireArea(requested);
    const policy = photoPolicy(area);
    if (
      !policy?.notice.includes(REUSABLE_VISUAL_NOTICE) ||
      !this.capability(area).available
    )
      return { consent: null };
    const row = await this.reusableConsent(this.db, user.id, area, policy);
    return { consent: row };
  }
  async consent(user: AuthenticatedUser, dto: PhotoConsentDto) {
    const area = requireArea(dto.area === undefined ? "HAIR" : dto.area);
    const policy = this.enabled(area);
    // Preserve the version-only legacy single-use client contract. Every
    // current client sends the exact displayed notice and retention window;
    // reject a changed policy before recording a grant or touching storage.
    if (
      dto.policyVersion !== policy.version ||
      dto.accepted !== true ||
      (dto.acceptedNotice !== undefined &&
        dto.acceptedNotice !== policy.notice) ||
      (dto.acceptedRetentionHours !== undefined &&
        (dto.acceptedNotice !== policy.notice ||
          dto.acceptedRetentionHours !== policy.retentionHours))
    )
      throw new ConflictException("PHOTO_NOTICE_CHANGED");
    const reusable = dto.reusable === true;
    if (
      reusable &&
      (!policy.notice.includes(REUSABLE_VISUAL_NOTICE) ||
        dto.acceptedNotice !== policy.notice)
    )
      throw new ConflictException("PHOTO_NOTICE_CHANGED");
    await this.storage.assertPrivateBucket();
    const row = await this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      if (
        await tx.accountDeletionRequest.findUnique({
          where: { userId: user.id },
          select: { id: true },
        })
      )
        throw new ConflictException("ACCOUNT_DELETION_PENDING");
      if (reusable) {
        const existing = await this.reusableConsent(tx, user.id, area, policy);
        if (existing) return existing;
      }
      const consent = await tx.mvpPhotoConsent.create({
        data: {
          ownerId: user.id,
          ...consentPolicy(policy, area),
          reusable,
          expiresAt: new Date(Date.now() + policy.retentionHours * 3600000),
          auditExpiresAt: new Date(Date.now() + policy.auditDays * 86400000),
        },
      });
      await this.event(
        tx,
        user.id,
        consent.id,
        "photo.consent.granted",
        consent.auditExpiresAt,
      );
      return consent;
    });
    return {
      id: row.id,
      expiresAt: row.expiresAt,
      area: row.area,
      policyVersion: row.policyVersion,
      ...(reusable ? { reusable: true } : {}),
    };
  }
  private activePhoto(
    ownerId: string,
    photoId: string,
    db = this.db,
    area: VisualArea = "HAIR",
    purpose: VisualPhotoPurpose = "SELF_ANALYSIS",
  ) {
    const policy =
      purpose === "SELF_ANALYSIS" ? photoPolicy(area) : targetPhotoPolicy(area);
    if (!policy) return null;
    return db.mvpPhoto.findFirst({
      where: {
        id: photoId,
        ownerId,
        deletedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        consent: {
          revokedAt: null,
          expiresAt: {
            gt: new Date(),
            ...(purpose === "DESIRED_LOOK"
              ? { lte: new Date(Date.now() + policy.retentionHours * 3600000) }
              : {}),
          },
          ownerId,
          ...consentPolicy(policy, area, purpose),
        },
      },
      include: { consent: true },
    });
  }
  async assertUploadConsent(
    user: AuthenticatedUser,
    id: string,
    requested: unknown = "HAIR",
    purpose: VisualPhotoPurpose = "SELF_ANALYSIS",
  ) {
    const area = requireArea(requested);
    const policy = this.enabledPhotoPurpose(area, purpose);
    const valid = await this.db.mvpPhotoConsent.findFirst({
      where: {
        id,
        ownerId: user.id,
        ...consentPolicy(policy, area, purpose),
        ...(purpose === "SELF_ANALYSIS"
          ? uploadableConsent(policy)
          : { reusable: false, photos: { none: {} } }),
        revokedAt: null,
        expiresAt: {
          gt: new Date(),
          ...(purpose === "DESIRED_LOOK"
            ? { lte: new Date(Date.now() + policy.retentionHours * 3600000) }
            : {}),
        },
      },
      select: { id: true },
    });
    if (!valid) throw new NotFoundException("PHOTO_UNAVAILABLE");
  }
  async upload(
    user: AuthenticatedUser,
    consentId: string,
    bytes: Buffer,
    mime: string,
    requested: unknown = "HAIR",
    purpose: VisualPhotoPurpose = "SELF_ANALYSIS",
  ) {
    const area = requireArea(requested);
    const policy = this.enabledPhotoPurpose(area, purpose);
    if (
      !(
        await this.abuse.consume(
          { scope: "ACTOR", limit: 10, windowMs: 86400000 },
          `mvp-uploads:${user.id}`,
        )
      ).allowed
    )
      throw new HttpException("PHOTO_UPLOAD_LIMIT_REACHED", 429);
    const jpeg = await this.storage.normalize(bytes, mime, true);
    const photo = await this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const consent = await tx.mvpPhotoConsent.findFirst({
        where: {
          id: consentId,
          ownerId: user.id,
          ...consentPolicy(policy, area, purpose),
          ...(purpose === "SELF_ANALYSIS"
            ? uploadableConsent(policy)
            : { reusable: false }),
          revokedAt: null,
          expiresAt: {
            gt: new Date(),
            ...(purpose === "DESIRED_LOOK"
              ? { lte: new Date(Date.now() + policy.retentionHours * 3600000) }
              : {}),
          },
        },
      });
      if (!consent) throw new NotFoundException("PHOTO_CONSENT_UNAVAILABLE");
      if (
        purpose === "DESIRED_LOOK" &&
        (await tx.mvpPhoto.findFirst({
          where: { ownerId: user.id, consentId },
          select: { id: true },
        }))
      )
        throw new ConflictException("TARGET_PHOTO_CONSENT_ALREADY_USED");
      const photo = await tx.mvpPhoto.create({
        data: {
          ownerId: user.id,
          consentId: consent.id,
          objectKey: `private/mvp/${randomUUID()}`,
          mime: "image/jpeg",
          bytes: jpeg.length,
          uploadExpiresAt: new Date(Date.now() + 120000),
          expiresAt: consent.expiresAt,
        },
      });
      await this.event(
        tx,
        user.id,
        photo.id,
        "photo.upload.authorized",
        consent.auditExpiresAt,
      );
      return photo;
    });
    try {
      if (Date.now() > new Date(photo.uploadExpiresAt).getTime() - 30000)
        throw new ServiceUnavailableException("PHOTO_UPLOAD_EXPIRED");
      if (purpose === "DESIRED_LOOK") {
        this.enabledPhotoPurpose(area, purpose);
        if (
          !(await this.activePhoto(user.id, photo.id, this.db, area, purpose))
        )
          throw new NotFoundException("PHOTO_UNAVAILABLE");
      }
      await this.storage.put(photo.objectKey, jpeg);
      if (
        purpose === "DESIRED_LOOK" &&
        !this.targetCapability(area).available
      ) {
        await this.storage.erase(photo.objectKey);
        throw new NotFoundException("PHOTO_UNAVAILABLE");
      }
      if (
        !(await this.activePhoto(user.id, photo.id, this.db, area, purpose))
      ) {
        await this.storage.erase(photo.objectKey);
        throw new NotFoundException("PHOTO_UNAVAILABLE");
      }
      return {
        id: photo.id,
        expiresAt: photo.expiresAt,
        area,
        ...(purpose === "DESIRED_LOOK" ? { purpose } : {}),
      };
    } catch (error) {
      await this.db.mvpPhoto.updateMany({
        where: { id: photo.id, ownerId: user.id },
        data: { revokedAt: new Date() },
      });
      throw error;
    }
  }
  private async targetDraftSource(
    user: AuthenticatedUser,
    sessionId: string,
    area: VisualArea,
    tx: PrismaService,
  ) {
    this.enabledPhotoPurpose(area, "DESIRED_LOOK");
    const session = await this.get(user, sessionId, tx, area);
    if (
      session.status !== "PLAN" ||
      session.provider !== "OPENAI" ||
      !session.model ||
      session.attempts < 1 ||
      session.attempts > 3 ||
      validateVisualPlan(session.output, area).status !== "PLAN"
    )
      throw new BadRequestException("VISUAL_PLAN_REQUIRED");
    return session;
  }
  private async targetDraftIn(
    user: AuthenticatedUser,
    sessionId: string,
    area: VisualArea,
    tx: PrismaService,
  ): Promise<DesiredLookDraftReceipt> {
    const source = await this.targetDraftSource(user, sessionId, area, tx);
    const base = {
      area,
      sessionId,
      attempts: source.attempts,
      comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED" as const,
      draft: null,
    };
    const row = await tx.mvpDesiredLookDraft.findFirst({
      where: {
        ownerId: user.id,
        sessionId,
        attempts: source.attempts,
        expiresAt: { gt: new Date() },
      },
    });
    if (!row) return base;
    const target = await this.activePhoto(
      user.id,
      row.targetPhotoId,
      tx,
      area,
      "DESIRED_LOOK",
    );
    if (
      !target ||
      row.expiresAt.getTime() >
        Math.min(
          source.expiresAt.getTime(),
          target.expiresAt.getTime(),
          target.consent.expiresAt.getTime(),
        )
    )
      return base;
    return {
      ...base,
      draft: {
        targetPhotoId: target.id,
        consentId: target.consentId,
        expiresAt: row.expiresAt.toISOString(),
      },
    };
  }
  async desiredLookDraft(
    user: AuthenticatedUser,
    sessionId: string,
    requested: unknown = "HAIR",
  ) {
    const area = requireArea(requested);
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      return this.targetDraftIn(user, sessionId, area, tx);
    });
  }
  async linkDesiredLook(
    user: AuthenticatedUser,
    sessionId: string,
    dto: DesiredLookDraftDto,
  ): Promise<DesiredLookDraftReceipt> {
    const area = requireArea(dto.area);
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const session = await this.targetDraftSource(user, sessionId, area, tx);
      if (session.attempts !== dto.expectedAttempt)
        throw new ConflictException("VISUAL_SESSION_CHANGED");
      const target = await this.activePhoto(
        user.id,
        dto.targetPhotoId,
        tx,
        area,
        "DESIRED_LOOK",
      );
      if (!target) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const previous = await this.targetDraftIn(user, sessionId, area, tx);
      if (previous.draft?.targetPhotoId === target.id) return previous;
      if (previous.draft)
        throw new ConflictException("DESIRED_LOOK_ALREADY_LINKED");
      // Inactive/expired older associations never block a new one. No
      // active target associated with another report may be repurposed.
      await tx.mvpDesiredLookDraft.deleteMany({
        where: { ownerId: user.id, sessionId },
      });
      if (
        await tx.mvpDesiredLookDraft.findFirst({
          where: { ownerId: user.id, targetPhotoId: target.id },
        })
      )
        throw new ConflictException("DESIRED_LOOK_ALREADY_LINKED");
      const expiresAt = new Date(
        Math.min(
          session.expiresAt.getTime(),
          target.expiresAt.getTime(),
          target.consent.expiresAt.getTime(),
        ),
      );
      if (expiresAt.getTime() <= Date.now())
        throw new NotFoundException("PHOTO_UNAVAILABLE");
      await tx.mvpDesiredLookDraft.create({
        data: {
          ownerId: user.id,
          sessionId,
          targetPhotoId: target.id,
          attempts: session.attempts,
          expiresAt,
        },
      });
      await this.event(
        tx,
        user.id,
        sessionId,
        "photo.target.draft.linked",
        target.consent.auditExpiresAt,
      );
      return this.targetDraftIn(user, sessionId, area, tx);
    });
  }
  comparisonCapability(
    requested: unknown = "HAIR",
  ): DesiredLookComparisonCapability {
    const area = isArea(requested) ? requested : null;
    const policy = area ? targetComparisonPolicy(area) : null;
    let available = false;
    if (
      area &&
      policy?.notice.includes(DESIRED_LOOK_COMPARISON_NOTICE) &&
      this.targetCapability(area).available &&
      this.ai.canCompareDesiredLook(area)
    ) {
      try {
        desiredLookCostContext(
          process.env["OPENAI_" + area + "_TARGET_COMPARISON_MODEL"]!.trim(),
          { actorId: "readiness", event: { kind: "visual", id: "readiness" } },
          area,
        );
        available = true;
      } catch {
        /* Incomplete independent pricing remains unavailable. */
      }
    }
    return {
      area,
      available,
      policy:
        available && policy
          ? {
              version: policy.version,
              notice: policy.notice,
              retentionHours: policy.retentionHours,
            }
          : null,
      reason: available
        ? "COMPARISON_READY_FOR_AUTHORIZATION"
        : "PROVIDER_ACCEPTANCE_REQUIRED",
    };
  }
  private enabledComparison(area: VisualArea) {
    const policy = targetComparisonPolicy(area);
    if (!policy || !this.comparisonCapability(area).available)
      throw new ServiceUnavailableException(
        "DESIRED_LOOK_PROVIDER_ACCEPTANCE_REQUIRED",
      );
    return {
      ...policy,
      hash: createHash("sha256").update(policy.notice).digest("hex"),
    };
  }
  private async comparisonIn(
    user: AuthenticatedUser,
    sessionId: string,
    area: VisualArea,
    tx: PrismaService,
  ) {
    const policy = this.enabledComparison(area);
    const linked = await this.targetDraftIn(user, sessionId, area, tx);
    if (!linked.draft)
      throw new NotFoundException("DESIRED_LOOK_DRAFT_UNAVAILABLE");
    const row = await tx.mvpDesiredLookDraft.findFirst({
      where: {
        ownerId: user.id,
        sessionId,
        targetPhotoId: linked.draft.targetPhotoId,
        attempts: linked.attempts,
        expiresAt: { gt: new Date() },
      },
    });
    if (!row) throw new NotFoundException("DESIRED_LOOK_DRAFT_UNAVAILABLE");
    const base = {
      area,
      sessionId,
      targetPhotoId: row.targetPhotoId,
      attempts: row.attempts,
      expiresAt: row.expiresAt.toISOString(),
      comparison: null,
    };
    let receipt: DesiredLookComparisonReceipt = {
      ...base,
      status: "NOT_REQUESTED",
    };
    if (row.comparisonStatus !== null) {
      if (row.comparisonStatus === "REVOKED")
        receipt = { ...base, status: "REVOKED" };
      else if (
        row.comparisonPolicyVersion !== policy.version ||
        row.comparisonNoticeHash !== policy.hash
      )
        receipt = { ...base, status: "POLICY_CHANGED" };
      else if (
        !row.comparisonExpiresAt ||
        row.comparisonExpiresAt.getTime() <= Date.now() ||
        row.comparisonExpiresAt.getTime() >
          Date.now() + policy.retentionHours * 3600000 ||
        row.comparisonStatus === "EXPIRED"
      )
        receipt = { ...base, status: "EXPIRED" };
      else {
        const expiresAt = row.comparisonExpiresAt.toISOString();
        if (row.comparisonStatus === "READY") {
          const comparison = readDesiredLookComparison(
            area,
            row.comparisonOutput,
          );
          receipt =
            comparison &&
            row.comparisonProvider === "OPENAI" &&
            row.comparisonModel
              ? { ...base, expiresAt, status: "READY", comparison }
              : { ...base, expiresAt, status: "FAILED" };
        } else if (
          row.comparisonStatus === "RUNNING" &&
          row.comparisonAcceptedAt &&
          Date.now() - row.comparisonAcceptedAt.getTime() < 120000
        )
          receipt = { ...base, expiresAt, status: "RUNNING" };
        else receipt = { ...base, expiresAt, status: "FAILED" };
      }
    }
    return { row, receipt, policy };
  }
  async desiredLookComparison(
    user: AuthenticatedUser,
    sessionId: string,
    requested: unknown = "HAIR",
  ) {
    const area = requireArea(requested);
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      return (await this.comparisonIn(user, sessionId, area, tx)).receipt;
    });
  }
  // Caller already owns the photo advisory transaction lock. No image read,
  // provider request, or new grant is needed for a cosmetic directory lookup.
  async requireDesiredLookConsultation(
    user: AuthenticatedUser,
    sessionId: string,
    area: VisualArea,
    targetPhotoId: string,
    expectedAttempt: number,
    tx: PrismaService,
  ) {
    const { receipt } = await this.comparisonIn(user, sessionId, area, tx);
    if (
      receipt.targetPhotoId !== targetPhotoId ||
      receipt.attempts !== expectedAttempt ||
      receipt.status !== "READY" ||
      receipt.comparison?.status !== "CONSULTATION"
    )
      throw new ConflictException("DESIRED_LOOK_CONSULTATION_UNAVAILABLE");
  }
  // Comparison permission can be withdrawn without withdrawing the target
  // photo grant, even while the provider or its policy is disabled.
  async withdrawDesiredLookComparison(
    user: AuthenticatedUser,
    sessionId: string,
    dto: DesiredLookDraftDto,
  ) {
    const area = requireArea(dto.area);
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const row = await tx.mvpDesiredLookDraft.findFirst({
        where: {
          ownerId: user.id,
          sessionId,
          targetPhotoId: dto.targetPhotoId,
          attempts: dto.expectedAttempt,
          targetPhoto: { consent: { area, purpose: "DESIRED_LOOK" } },
        },
        include: { targetPhoto: { include: { consent: true } } },
      });
      if (!row) throw new NotFoundException("DESIRED_LOOK_DRAFT_UNAVAILABLE");
      if (row.comparisonStatus === null)
        return { status: "NOT_REQUESTED" as const };
      if (row.comparisonStatus !== "REVOKED") {
        await tx.mvpDesiredLookDraft.updateMany({
          where: {
            ownerId: user.id,
            sessionId,
            targetPhotoId: dto.targetPhotoId,
            attempts: dto.expectedAttempt,
          },
          data: {
            comparisonStatus: "REVOKED",
            comparisonOutput: Prisma.DbNull,
            comparisonProvider: null,
            comparisonModel: null,
          },
        });
        await this.event(
          tx,
          user.id,
          sessionId,
          "photo.target.comparison.withdrawn",
          row.targetPhoto.consent.auditExpiresAt,
        );
      }
      return {
        status: "REVOKED" as const,
        comparisonOutputCleared: true as const,
      };
    });
  }
  private async comparisonAssets(
    user: AuthenticatedUser,
    sessionId: string,
    area: VisualArea,
    requestId: string,
  ) {
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const state = await this.comparisonIn(user, sessionId, area, tx);
      if (
        state.receipt.status !== "RUNNING" ||
        state.row.comparisonRequestId !== requestId
      )
        throw new NotFoundException("DESIRED_LOOK_COMPARISON_UNAVAILABLE");
      const source = await tx.mvpPhotoAnalysis.findFirst({
        where: {
          ownerId: user.id,
          id: sessionId,
          status: "PLAN",
          attempts: state.row.attempts,
        },
        select: { photoId: true },
      });
      if (!source) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const current = await this.activePhoto(user.id, source.photoId, tx, area);
      const target = await this.activePhoto(
        user.id,
        state.row.targetPhotoId,
        tx,
        area,
        "DESIRED_LOOK",
      );
      if (!current || !target) throw new NotFoundException("PHOTO_UNAVAILABLE");
      return { current, target };
    });
  }
  async compareDesiredLook(
    user: AuthenticatedUser,
    sessionId: string,
    dto: DesiredLookCompareDto,
  ): Promise<DesiredLookComparisonReceipt> {
    const area = requireArea(dto.area);
    const claim = await this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const { row, receipt, policy } = await this.comparisonIn(
        user,
        sessionId,
        area,
        tx,
      );
      if (
        dto.accepted !== true ||
        dto.policyVersion !== policy.version ||
        dto.acceptedNotice !== policy.notice ||
        (dto.acceptedRetentionHours !== undefined &&
          dto.acceptedRetentionHours !== policy.retentionHours)
      )
        throw new ConflictException("PHOTO_NOTICE_CHANGED");
      if (
        dto.expectedAttempt !== row.attempts ||
        dto.targetPhotoId !== row.targetPhotoId
      )
        throw new ConflictException("VISUAL_SESSION_CHANGED");
      // The same pair and notice can never silently create another provider hold.
      if (row.comparisonStatus !== null) return { requestId: null, receipt };
      if (
        await tx.accountDeletionRequest.findUnique({
          where: { userId: user.id },
          select: { id: true },
        })
      )
        throw new ConflictException("ACCOUNT_DELETION_PENDING");
      const target = await this.activePhoto(
        user.id,
        row.targetPhotoId,
        tx,
        area,
        "DESIRED_LOOK",
      );
      if (!target) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const acceptedAt = new Date();
      const expiresAt = new Date(
        Math.min(
          row.expiresAt.getTime(),
          acceptedAt.getTime() + policy.retentionHours * 3600000,
        ),
      );
      if (expiresAt.getTime() <= acceptedAt.getTime())
        throw new NotFoundException("PHOTO_UNAVAILABLE");
      const requestId = createHash("sha256")
        .update(
          JSON.stringify([
            sessionId,
            row.attempts,
            row.targetPhotoId,
            policy.version,
            policy.hash,
          ]),
        )
        .digest("hex");
      const count = await tx.mvpDesiredLookDraft.updateMany({
        where: {
          ownerId: user.id,
          sessionId,
          targetPhotoId: row.targetPhotoId,
          attempts: row.attempts,
          comparisonStatus: null,
        },
        data: {
          comparisonStatus: "RUNNING",
          comparisonRequestId: requestId,
          comparisonPolicyVersion: policy.version,
          comparisonNoticeHash: policy.hash,
          comparisonAcceptedAt: acceptedAt,
          comparisonExpiresAt: expiresAt,
        },
      });
      if (count.count !== 1)
        throw new ConflictException("VISUAL_SESSION_CHANGED");
      await this.event(
        tx,
        user.id,
        sessionId,
        "photo.target.comparison.authorized",
        new Date(
          Math.min(
            target.consent.auditExpiresAt.getTime(),
            acceptedAt.getTime() + policy.auditDays * 86400000,
          ),
        ),
      );
      return {
        requestId,
        receipt: {
          ...receipt,
          status: "RUNNING" as const,
          expiresAt: expiresAt.toISOString(),
        },
      };
    });
    if (!claim.requestId) return claim.receipt;
    const requestId = claim.requestId;
    try {
      await this.guard.consume(user.id, {
        purpose: "DESIRED_LOOK_COMPARISON",
        area,
      });
      const assets = await this.comparisonAssets(
        user,
        sessionId,
        area,
        requestId,
      );
      const [currentJpeg, targetJpeg] = await Promise.all([
        this.storage.sanitizedJpeg(
          assets.current.objectKey,
          assets.current.bytes,
          assets.current.mime,
          true,
        ),
        this.storage.sanitizedJpeg(
          assets.target.objectKey,
          assets.target.bytes,
          assets.target.mime,
          true,
        ),
      ]);
      const fresh = await this.comparisonAssets(
        user,
        sessionId,
        area,
        requestId,
      );
      if (
        fresh.current.id !== assets.current.id ||
        fresh.target.id !== assets.target.id ||
        fresh.current.objectKey !== assets.current.objectKey ||
        fresh.target.objectKey !== assets.target.objectKey
      )
        throw new NotFoundException("PHOTO_UNAVAILABLE");
      const result = await this.ai.compareDesiredLookForActor(
        { area, currentJpeg, targetJpeg },
        { actorId: user.id, event: { kind: "visual", id: requestId } },
        async () => {
          await this.guard.assertEnabled("MVP_VISUAL");
          const finalAssets = await this.comparisonAssets(
            user,
            sessionId,
            area,
            requestId,
          );
          if (
            finalAssets.current.objectKey !== fresh.current.objectKey ||
            finalAssets.target.objectKey !== fresh.target.objectKey
          )
            throw new NotFoundException("PHOTO_UNAVAILABLE");
        },
      );
      const comparison = readDesiredLookComparison(area, result.comparison);
      if (
        !comparison ||
        result.provider !== "OPENAI" ||
        result.model !==
          process.env["OPENAI_" + area + "_TARGET_COMPARISON_MODEL"]?.trim()
      )
        throw new ServiceUnavailableException("DESIRED_LOOK_OUTPUT_INVALID");
      this.guard.assertOutput(comparison);
      return await this.db.$transaction(async (tx: PrismaService) => {
        await this.lock(tx, user.id);
        const state = await this.comparisonIn(user, sessionId, area, tx);
        if (
          state.receipt.status !== "RUNNING" ||
          state.row.comparisonRequestId !== requestId ||
          state.row.targetPhotoId !== fresh.target.id
        )
          throw new NotFoundException("DESIRED_LOOK_COMPARISON_UNAVAILABLE");
        const source = await tx.mvpPhotoAnalysis.findFirst({
          where: {
            ownerId: user.id,
            id: sessionId,
            status: "PLAN",
            attempts: state.row.attempts,
            photoId: fresh.current.id,
          },
          select: { photoId: true },
        });
        const finalSource = source
          ? await this.activePhoto(user.id, source.photoId, tx, area)
          : null;
        const finalTarget = await this.activePhoto(
          user.id,
          state.row.targetPhotoId,
          tx,
          area,
          "DESIRED_LOOK",
        );
        if (
          !finalSource ||
          !finalTarget ||
          finalSource.objectKey !== fresh.current.objectKey ||
          finalTarget.objectKey !== fresh.target.objectKey
        )
          throw new NotFoundException("PHOTO_UNAVAILABLE");
        const updated = await tx.mvpDesiredLookDraft.updateMany({
          where: {
            ownerId: user.id,
            sessionId,
            comparisonRequestId: requestId,
            comparisonStatus: "RUNNING",
            comparisonExpiresAt: { gt: new Date() },
          },
          data: {
            comparisonStatus: "READY",
            comparisonOutput: { ...comparison },
            comparisonProvider: result.provider,
            comparisonModel: result.model,
          },
        });
        if (updated.count !== 1)
          throw new ConflictException("VISUAL_SESSION_CHANGED");
        return (await this.comparisonIn(user, sessionId, area, tx)).receipt;
      });
    } catch (error) {
      await this.db.mvpDesiredLookDraft
        .updateMany({
          where: {
            ownerId: user.id,
            sessionId,
            comparisonRequestId: requestId,
            comparisonStatus: "RUNNING",
            expiresAt: { gt: new Date() },
          },
          data: { comparisonStatus: "FAILED" },
        })
        .catch(() => undefined);
      throw error;
    }
  }
  async targetPreview(
    user: AuthenticatedUser,
    sessionId: string,
    targetPhotoId: string,
    requested: unknown = "HAIR",
  ): Promise<DesiredLookPhotoPreview> {
    const area = requireArea(requested);
    this.enabledPhotoPurpose(area, "DESIRED_LOOK");
    const session = await this.get(user, sessionId, this.db, area);
    if (
      session.status !== "PLAN" ||
      session.provider !== "OPENAI" ||
      !session.model
    )
      throw new BadRequestException("VISUAL_PLAN_REQUIRED");
    const linked = await this.desiredLookDraft(user, sessionId, area);
    if (linked.draft?.targetPhotoId !== targetPhotoId)
      throw new NotFoundException("PHOTO_UNAVAILABLE");
    const photo = await this.activePhoto(
      user.id,
      targetPhotoId,
      this.db,
      area,
      "DESIRED_LOOK",
    );
    if (!photo) throw new NotFoundException("PHOTO_UNAVAILABLE");
    if (
      !(
        await this.abuse.consume(
          { scope: "ACTOR", limit: 60, windowMs: 3600000 },
          "target-preview:" + user.id,
        )
      ).allowed
    )
      throw new HttpException("PHOTO_READ_LIMIT_REACHED", 429);
    const jpeg = await this.storage.sanitizedJpeg(
      photo.objectKey,
      photo.bytes,
      photo.mime,
      true,
    );
    // Target stays separate from the current user's self/session and Passport
    // photos. No provider is invoked by this private preview.
    const fresh = await this.activePhoto(
      user.id,
      targetPhotoId,
      this.db,
      area,
      "DESIRED_LOOK",
    );
    const current = await this.get(user, sessionId, this.db, area);
    const currentLink = await this.desiredLookDraft(user, sessionId, area);
    this.enabledPhotoPurpose(area, "DESIRED_LOOK");
    if (
      !fresh ||
      currentLink.draft?.targetPhotoId !== targetPhotoId ||
      currentLink.attempts !== session.attempts ||
      fresh.objectKey !== photo.objectKey ||
      current.status !== "PLAN" ||
      current.provider !== session.provider ||
      current.model !== session.model ||
      current.attempts !== session.attempts ||
      current.expiresAt.getTime() !== session.expiresAt.getTime()
    )
      throw new NotFoundException("PHOTO_UNAVAILABLE");
    const expiresAt = new Date(
      Math.min(
        current.expiresAt.getTime(),
        fresh.expiresAt.getTime(),
        Date.parse(currentLink.draft.expiresAt),
      ),
    );
    if (expiresAt.getTime() <= Date.now())
      throw new NotFoundException("PHOTO_UNAVAILABLE");
    return {
      area,
      sessionId,
      targetPhotoId,
      attempts: current.attempts,
      expiresAt: expiresAt.toISOString(),
      jpeg: jpeg.toString("base64"),
      comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
    };
  }
  async create(user: AuthenticatedUser, dto: VisualSessionDto) {
    const area = requireArea(dto.area === undefined ? "HAIR" : dto.area);
    this.enabled(area);
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const photo = await this.activePhoto(user.id, dto.photoId, tx, area);
      if (!photo) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const row = await tx.mvpPhotoAnalysis.create({
        data: {
          ownerId: user.id,
          photoId: photo.id,
          intent: dto.intent,
          target: dto.target,
          answers: [],
          expiresAt: photo.expiresAt,
        },
        select: visualProjection,
      });
      return { ...row, area };
    });
  }
  async list(user: AuthenticatedUser, requested: unknown = "HAIR") {
    const area = requireArea(requested);
    assertMvpEnabled();
    const policy = photoPolicy(area);
    if (!policy) return { items: [] };
    const now = new Date();
    const rows: VisualSessionSummaryRow[] =
      await this.db.mvpPhotoAnalysis.findMany({
        where: {
          ownerId: user.id,
          status: {
            in: ["CREATED", "RUNNING", "NEEDS_INFORMATION", "PLAN", "FAILED"],
          },
          expiresAt: { gt: now },
          photo: {
            ownerId: user.id,
            deletedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
            consent: {
              ownerId: user.id,
              revokedAt: null,
              expiresAt: { gt: now },
              ...consentPolicy(policy, area),
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
        select: {
          id: true,
          status: true,
          expiresAt: true,
          createdAt: true,
          intent: true,
          target: true,
          photo: { select: { consentId: true } },
        },
      });
    return {
      items: rows.map(({ photo, ...row }) => ({
        ...row,
        area,
        consentId: photo.consentId,
      })),
    };
  }
  // A repeated consultation of the same photograph is not a change over time.
  // Never return photo IDs, storage keys, private goals or provider text here.
  async comparison(user: AuthenticatedUser, requested: unknown = "HAIR") {
    const area = requireArea(requested);
    assertMvpEnabled();
    const policy = photoPolicy(area);
    if (!policy || !storageConfigured()) return { area, items: [] };
    const now = new Date();
    const rows = await this.db.mvpPhotoAnalysis.findMany({
      where: {
        ownerId: user.id,
        owner: { accountDeletedAt: null },
        status: "PLAN",
        provider: "OPENAI",
        model: { not: null },
        output: { not: Prisma.AnyNull },
        attempts: { gt: 0 },
        expiresAt: { gt: now },
        photo: {
          ownerId: user.id,
          deletedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
          consent: {
            ownerId: user.id,
            revokedAt: null,
            expiresAt: { gt: now },
            ...consentPolicy(policy, area),
          },
        },
      },
      distinct: ["photoId"],
      orderBy: [
        { photo: { createdAt: "desc" } },
        { updatedAt: "desc" },
        { id: "desc" },
      ],
      take: 2,
      select: {
        id: true,
        attempts: true,
        photo: { select: { createdAt: true } },
      },
    });
    return {
      area,
      items: rows
        .map((row) => ({
          sessionId: row.id,
          attempts: row.attempts,
          storedAt: row.photo.createdAt,
        }))
        .reverse(),
    };
  }
  async get(
    user: AuthenticatedUser,
    id: string,
    db = this.db,
    requested: unknown = "HAIR",
  ) {
    const area = requireArea(requested);
    assertMvpEnabled();
    const policy = photoPolicy(area);
    if (!policy) throw new NotFoundException("VISUAL_SESSION_UNAVAILABLE");
    const row = await db.mvpPhotoAnalysis.findFirst({
      where: {
        id,
        ownerId: user.id,
        expiresAt: { gt: new Date() },
        photo: {
          deletedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          consent: {
            revokedAt: null,
            expiresAt: { gt: new Date() },
            ownerId: user.id,
            ...consentPolicy(policy, area),
          },
        },
      },
      select: visualProjection,
    });
    if (!row) throw new NotFoundException("VISUAL_SESSION_UNAVAILABLE");
    return { ...row, area };
  }
  // The caller supplies a session, never a storage key or a photo identifier.
  async reportPreview(
    user: AuthenticatedUser,
    id: string,
    requested: unknown = "HAIR",
  ) {
    const area = requireArea(requested);
    assertMvpEnabled();
    if (!storageConfigured())
      throw new ServiceUnavailableException("PRIVATE_STORAGE_REQUIRED");
    const read = async () => {
      const session = await this.db.mvpPhotoAnalysis.findFirst({
        where: {
          id,
          ownerId: user.id,
          expiresAt: { gt: new Date() },
          status: { in: ["PLAN", "NEEDS_INFORMATION"] },
          provider: "OPENAI",
          attempts: { gt: 0 },
        },
        select: {
          photoId: true,
          expiresAt: true,
          attempts: true,
          status: true,
        },
      });
      const photo =
        session &&
        (await this.activePhoto(user.id, session.photoId, this.db, area));
      if (!session || !photo)
        throw new NotFoundException("VISUAL_SESSION_UNAVAILABLE");
      return { session, photo };
    };
    const { session, photo } = await read();
    if (
      !(
        await this.abuse.consume(
          { scope: "ACTOR", limit: 60, windowMs: 3600000 },
          "visual-preview:" + user.id,
        )
      ).allowed
    )
      throw new HttpException("PHOTO_READ_LIMIT_REACHED", 429);
    const jpeg = await this.storage.sanitizedJpeg(
      photo.objectKey,
      photo.bytes,
      photo.mime,
    );
    const fresh = await read();
    if (
      session.photoId !== fresh.session.photoId ||
      photo.objectKey !== fresh.photo.objectKey ||
      session.attempts !== fresh.session.attempts ||
      session.status !== fresh.session.status
    )
      throw new NotFoundException("VISUAL_SESSION_UNAVAILABLE");
    return {
      sessionId: id,
      area,
      attempts: session.attempts,
      expiresAt: new Date(
        Math.min(
          fresh.session.expiresAt.getTime(),
          fresh.photo.expiresAt.getTime(),
          fresh.photo.consent.expiresAt.getTime(),
        ),
      ),
      jpeg: jpeg.toString("base64"),
    };
  }
  async analyze(
    user: AuthenticatedUser,
    id: string,
    answers: string[],
    expectedAttempt: number,
    requested: unknown = "HAIR",
  ) {
    const area = requireArea(requested);
    this.enabled(area);
    const session = await this.db.mvpPhotoAnalysis.findFirst({
      where: { id, ownerId: user.id },
    });
    if (
      !session ||
      !(await this.activePhoto(user.id, session.photoId, this.db, area))
    )
      throw new NotFoundException("VISUAL_SESSION_UNAVAILABLE");
    if (session.status === "PLAN") return this.get(user, id, this.db, area);
    if (session.attempts !== expectedAttempt)
      throw new ConflictException("VISUAL_SESSION_CHANGED");
    if (
      !["CREATED", "NEEDS_INFORMATION", "FAILED"].includes(session.status) ||
      session.attempts >= 3
    )
      throw new ConflictException("VISUAL_SESSION_BUSY_OR_LIMITED");
    const previous = (session.answers ?? []) as string[];
    const questions =
      (session.output as unknown as VisualPlan | null)?.questions ?? [];
    if (
      (session.status === "CREATED" && answers.length) ||
      (session.status === "NEEDS_INFORMATION" &&
        answers.length !== questions.length) ||
      previous.length + answers.length > 9
    )
      throw new BadRequestException("VISUAL_ANSWERS_INVALID");
    const claim = await this.db.mvpPhotoAnalysis.updateMany({
      where: {
        id,
        ownerId: user.id,
        status: session.status,
        attempts: session.attempts,
      },
      data: { status: "RUNNING", attempts: { increment: 1 } },
    });
    if (claim.count !== 1)
      throw new ConflictException("VISUAL_SESSION_BUSY_OR_LIMITED");
    let quotaAccepted = false;
    try {
      await this.guard.consume(user.id, {
        intent: session.intent,
        target: session.target,
        answers: [...previous, ...answers],
      });
      quotaAccepted = true;
      const photo = await this.activePhoto(
        user.id,
        session.photoId,
        this.db,
        area,
      );
      if (!photo) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const jpeg = await this.storage.sanitizedJpeg(
        photo.objectKey,
        photo.bytes,
        photo.mime,
        true,
      );
      const release = await loadVisualReference(this.db, area);
      // Storage, sanitization and reference review can finish after withdrawal.
      // Re-check the customer consent immediately before disclosure.
      const fresh = await this.activePhoto(
        user.id,
        session.photoId,
        this.db,
        area,
      );
      if (!fresh) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const reference = await selectAppearanceReference(
        release,
        jpeg,
        fresh.consent,
      );
      if (
        reference !== release &&
        ((await loadVisualReference(this.db, area))?.revision !==
          reference?.revision ||
          !(await this.activePhoto(user.id, session.photoId, this.db, area)))
      )
        throw new ServiceUnavailableException(
          "VISUAL_REFERENCE_REVIEW_REQUIRED",
        );
      const result = await this.ai.analyzeForActor(
        {
          jpeg,
          area,
          intent: session.intent,
          target: session.target,
          answers: [...previous, ...answers],
          ...(reference ? { reference } : {}),
        },
        {
          actorId: user.id,
          event: {
            kind: "visual",
            id: createHash("sha256")
              .update(JSON.stringify([id, session.attempts + 1]))
              .digest("hex"),
          },
        },
      );
      if (result.referenceRevision !== reference?.revision)
        throw new ServiceUnavailableException(
          "VISUAL_REFERENCE_REVIEW_REQUIRED",
        );
      this.guard.assertOutput(result.plan);
      await this.db.$transaction(async (tx: PrismaService) => {
        await this.lock(tx, user.id);
        if (!(await this.activePhoto(user.id, session.photoId, tx, area)))
          throw new NotFoundException("PHOTO_UNAVAILABLE");
        if (
          (await loadVisualReference(tx, area))?.revision !==
          reference?.revision
        )
          throw new ServiceUnavailableException(
            "VISUAL_REFERENCE_REVIEW_REQUIRED",
          );
        const committed = await tx.mvpPhotoAnalysis.updateMany({
          where: {
            id,
            ownerId: user.id,
            status: "RUNNING",
            attempts: session.attempts + 1,
            expiresAt: { gt: new Date() },
          },
          data: {
            status: result.plan.status,
            output: { ...result.plan },
            provider: result.provider,
            model: result.model,
            referenceRevision: reference?.revision ?? null,
            answers: [...previous, ...answers],
          },
        });
        if (committed.count !== 1)
          throw new ConflictException("VISUAL_SESSION_CHANGED");
        await this.event(
          tx,
          user.id,
          id,
          "visual.analysis.completed",
          photo.consent.auditExpiresAt,
        );
      });
      return this.get(user, id, this.db, area);
    } catch (error) {
      const quotaDenied =
        !quotaAccepted &&
        error instanceof HttpException &&
        error.getStatus() === 429;
      await this.db.mvpPhotoAnalysis.updateMany({
        where: {
          id,
          ownerId: user.id,
          status: "RUNNING",
          attempts: session.attempts + 1,
        },
        data: quotaDenied
          ? { status: session.status, attempts: session.attempts }
          : { status: "FAILED" },
      });
      throw error;
    }
  }
  private async passportVisit(
    db: PrismaService,
    ownerId: string,
    resultId: string,
  ) {
    const visit = await db.beautyJobResult.findFirst({
      where: {
        id: resultId,
        passportPublishedAt: { not: null },
        appointment: { status: "COMPLETED", customer: { userId: ownerId } },
      },
      select: { id: true },
    });
    if (!visit) throw new NotFoundException("PASSPORT_VISIT_UNAVAILABLE");
  }
  async passportPhotos(user: AuthenticatedUser, resultId: string) {
    assertMvpEnabled();
    await this.passportVisit(this.db, user.id, resultId);
    const policy = photoPolicy();
    if (!policy || !storageConfigured()) return { available: false, items: [] };
    const now = new Date();
    const where = {
      ownerId: user.id,
      revokedAt: null,
      deletedAt: null,
      expiresAt: { gt: now },
      consent: {
        ownerId: user.id,
        revokedAt: null,
        expiresAt: { gt: now },
        ...consentPolicy(policy),
      },
    };
    const select = {
      id: true,
      createdAt: true,
      expiresAt: true,
      passportLink: { select: { side: true } },
    } as const;
    const linked = await this.db.mvpPhoto.findMany({
      where: { ...where, passportLink: { ownerId: user.id, resultId } },
      select,
      take: 2,
    });
    const available = await this.db.mvpPhoto.findMany({
      where: { ...where, passportLink: null },
      select,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return {
      available: true,
      items: [...linked, ...available].map(({ passportLink, ...p }) => ({
        ...p,
        side: passportLink?.side ?? null,
      })),
    };
  }
  async passportPreview(
    user: AuthenticatedUser,
    resultId: string,
    photoId: string,
  ) {
    assertMvpEnabled();
    if (!storageConfigured())
      throw new ServiceUnavailableException("PRIVATE_STORAGE_REQUIRED");
    await this.passportVisit(this.db, user.id, resultId);
    const photo = await this.activePhoto(user.id, photoId);
    if (!photo) throw new NotFoundException("PHOTO_UNAVAILABLE");
    if (
      !(
        await this.abuse.consume(
          { scope: "ACTOR", limit: 60, windowMs: 3600000 },
          "passport-preview:" + user.id,
        )
      ).allowed
    )
      throw new HttpException("PHOTO_READ_LIMIT_REACHED", 429);
    const jpeg = await this.storage.sanitizedJpeg(
      photo.objectKey,
      photo.bytes,
      photo.mime,
    );
    await this.passportVisit(this.db, user.id, resultId);
    const fresh = await this.activePhoto(user.id, photoId);
    if (!fresh || fresh.objectKey !== photo.objectKey)
      throw new NotFoundException("PHOTO_UNAVAILABLE");
    return {
      photoId,
      expiresAt: fresh.expiresAt,
      jpeg: jpeg.toString("base64"),
    };
  }
  async linkPassportPhoto(
    user: AuthenticatedUser,
    resultId: string,
    photoId: string,
    side: "BEFORE" | "AFTER" | null,
  ) {
    if (side !== null) {
      assertMvpEnabled();
      if (!storageConfigured())
        throw new ServiceUnavailableException("PRIVATE_STORAGE_REQUIRED");
    }
    const ownerId = user.id;
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, ownerId);
      if (side === null) {
        const count = await tx.passportPhoto.deleteMany({
          where: { ownerId, resultId, photoId },
        });
        if (count.count) {
          const photo = await tx.mvpPhoto.findFirst({
            where: { ownerId, id: photoId },
            select: { consent: { select: { auditExpiresAt: true } } },
          });
          if (photo)
            await this.event(
              tx,
              ownerId,
              photoId,
              "photo.passport.removed",
              photo.consent.auditExpiresAt,
            );
        }
        return { linked: false };
      }
      await this.passportVisit(tx, ownerId, resultId);
      const photo = await this.activePhoto(ownerId, photoId, tx);
      if (!photo) throw new NotFoundException("PHOTO_UNAVAILABLE");
      const now = new Date();
      await tx.passportPhoto.deleteMany({
        where: {
          ownerId,
          resultId,
          side,
          photo: {
            OR: [
              { expiresAt: { lte: now } },
              { revokedAt: { not: null } },
              { deletedAt: { not: null } },
              { consent: { expiresAt: { lte: now } } },
              { consent: { revokedAt: { not: null } } },
              {
                consent: {
                  NOT: {
                    policyVersion: photo.consent.policyVersion,
                    noticeHash: photo.consent.noticeHash,
                  },
                },
              },
            ],
          },
        },
      });
      const links = await tx.passportPhoto.findMany({
        where: { OR: [{ photoId }, { resultId, side }] },
      });
      if (links.length) {
        if (
          links.length === 1 &&
          links[0]?.photoId === photoId &&
          links[0].resultId === resultId &&
          links[0].ownerId === ownerId &&
          links[0].side === side
        )
          return { linked: true };
        throw new ConflictException("PASSPORT_PHOTO_ALREADY_LINKED");
      }
      await tx.passportPhoto.create({
        data: { ownerId, photoId, resultId, side },
      });
      await this.event(
        tx,
        ownerId,
        photoId,
        "photo.passport." + side.toLowerCase(),
        photo.consent.auditExpiresAt,
      );
      return { linked: true };
    });
  }
  async discardUnusedPhoto(user: AuthenticatedUser, photoId: string) {
    // An interrupted reusable-consent upload must never revoke previous photos.
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const photo = await tx.mvpPhoto.findFirst({
        where: { id: photoId, ownerId: user.id },
        select: {
          id: true,
          revokedAt: true,
          deletedAt: true,
          consent: { select: { reusable: true, auditExpiresAt: true } },
          analyses: { select: { id: true }, take: 1 },
          passportLink: { select: { photoId: true } },
        },
      });
      if (!photo || !photo.consent.reusable)
        throw new NotFoundException("PHOTO_UNAVAILABLE");
      // Preserve a completed/uncertain session and any Passport link.
      if (photo.analyses.length || photo.passportLink)
        return { status: "LINKED" as const };
      if (!photo.revokedAt && !photo.deletedAt) {
        await tx.mvpPhoto.updateMany({
          where: {
            id: photo.id,
            ownerId: user.id,
            revokedAt: null,
            deletedAt: null,
          },
          data: { revokedAt: new Date() },
        });
        await this.event(
          tx,
          user.id,
          photo.id,
          "photo.upload.discarded",
          photo.consent.auditExpiresAt,
        );
      }
      return {
        status: "REVOKED" as const,
        physicalErasure: "PENDING_WORKER" as const,
      };
    });
  }
  async withdraw(user: AuthenticatedUser, consentId: string) {
    // Withdrawal remains possible when rollout/provider/policy is disabled.
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.lock(tx, user.id);
      const consent = await tx.mvpPhotoConsent.findFirst({
        where: { id: consentId, ownerId: user.id },
      });
      if (!consent) throw new NotFoundException("PHOTO_CONSENT_UNAVAILABLE");
      if (!consent.revokedAt) {
        await tx.mvpPhotoConsent.update({
          where: { id: consent.id },
          data: { revokedAt: new Date() },
        });
        await tx.mvpPhoto.updateMany({
          where: { ownerId: user.id, consentId },
          data: { revokedAt: new Date() },
        });
        await tx.passportPhoto.deleteMany({
          where: { ownerId: user.id, photo: { consentId } },
        });
        await tx.mvpPhotoAnalysis.updateMany({
          where: { ownerId: user.id, photo: { consentId } },
          data: {
            status: "REVOKED",
            output: Prisma.DbNull,
            referenceRevision: null,
            intent: "",
            target: "",
            answers: [],
            matchingStatus: null,
            matchingRequestId: null,
            matchingOutput: Prisma.DbNull,
          },
        });
        await this.event(
          tx,
          user.id,
          consent.id,
          "photo.consent.withdrawn",
          consent.auditExpiresAt,
        );
      }
      return { status: "REVOKED", physicalErasure: "PENDING_WORKER" };
    });
  }
}
