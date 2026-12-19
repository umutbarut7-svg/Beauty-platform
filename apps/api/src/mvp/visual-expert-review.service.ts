/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  appointmentMessaging,
  EXPERT_REVIEW_KINDS,
  EXPERT_REVIEW_NOTICE,
  EXPERT_REVIEW_POLICY_VERSION,
  type VisualArea,
  type ExpertShareOptions,
} from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import {
  appointmentMessagingEnabled,
  assignedAppointmentStaff,
} from "../notifications/appointment-message-access.js";
import { assertMessageText } from "../notifications/messaging.service.js";
import { assertMvpEnabled, photoPolicy } from "./providers/provider-config.js";
import { validateVisualPlan } from "./providers/openai-beauty.provider.js";
import { consentPolicy } from "./visual.service.js";
import { isCosmeticExpertAppointment } from "./visual-expert-options.js";
import type {
  AppendExpertReviewDto,
  MineExpertReviewDto,
  ShareExpertReviewDto,
} from "./visual-expert-review.dto.js";

type Tx = Prisma.TransactionClient;
const areas: readonly VisualArea[] = ["HAIR", "SKIN", "NAIL"];
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const noticeHash = digest(EXPERT_REVIEW_NOTICE);
const reviewSelect = {
  id: true,
  ordinal: true,
  kind: true,
  note: true,
  createdAt: true,
} satisfies Prisma.VisualExpertReviewSelect;
const shareInclude = {
  appointment: { select: { service: { select: { name: true } } } },
  reviews: { orderBy: { ordinal: "asc" }, select: reviewSelect },
} satisfies Prisma.VisualExpertShareInclude;
type Share = Prisma.VisualExpertShareGetPayload<{
  include: typeof shareInclude;
}>;

function unavailable(): never {
  throw new NotFoundException("EXPERT_REVIEW_UNAVAILABLE");
}
function enabled() {
  assertMvpEnabled();
  if (!appointmentMessagingEnabled())
    throw new ServiceUnavailableException("EXPERT_REVIEW_UNAVAILABLE");
}
function currentSharingPolicy(share: Share) {
  return (
    share.policyVersion === EXPERT_REVIEW_POLICY_VERSION &&
    share.noticeHash === noticeHash
  );
}

@Injectable()
export class VisualExpertReviewService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  // Serialize with the existing photo withdrawal/maintenance/account deletion
  // lock, then lock the booked appointment before checking its current owner
  // and assignment. No new provider, object storage reads, or live calls.
  private lock(tx: Tx, ownerId: string) {
    return tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"mvp-photo:" + ownerId}))::text`;
  }
  private async appointment(
    tx: Tx,
    businessId: string,
    appointmentId: string,
    ownerId: string,
  ) {
    await tx.$queryRaw`SELECT id FROM "Appointment" WHERE "businessId" = ${businessId} AND id = ${appointmentId} FOR UPDATE`;
    const visit = await tx.appointment.findFirst({
      where: {
        id: appointmentId,
        businessId,
        business: { status: "ACTIVE" },
        customer: { userId: ownerId, user: { accountDeletedAt: null } },
      },
      select: {
        status: true,
        staffMember: { select: { userId: true } },
        staff: {
          select: { id: true, userId: true, isActive: true, displayName: true },
        },
        service: {
          select: {
            name: true,
            category: { select: { name: true, isActive: true } },
            platformCategory: { select: { key: true, isActive: true } },
          },
        },
      },
    });
    const expertId = visit && assignedAppointmentStaff(visit);
    // A named, active staff profile and active business membership are required
    // to show precisely whom the customer is authorizing.
    if (
      !visit ||
      !visit.staff ||
      !expertId ||
      expertId === ownerId ||
      !visit.staff.displayName.trim() ||
      visit.staff.displayName.length > 200 ||
      !appointmentMessaging.canSendForAppointment(visit.status)
    )
      unavailable();
    const peer = await tx.businessMember.findUnique({
      where: { userId_businessId: { userId: expertId, businessId } },
      select: { role: true, user: { select: { accountDeletedAt: true } } },
    });
    if (
      !peer ||
      peer.user.accountDeletedAt ||
      !this.permissions.has(peer.role, "communication:write")
    )
      unavailable();
    if (
      await tx.communicationBlock.findFirst({
        where: {
          businessId,
          OR: [
            { blockerUserId: ownerId, blockedUserId: expertId },
            { blockerUserId: expertId, blockedUserId: ownerId },
          ],
        },
        select: { blockerUserId: true },
      })
    )
      unavailable();
    return {
      expertId,
      recipientId: digest(
        JSON.stringify([businessId, appointmentId, visit.staff.id, expertId]),
      ),
      recipientName: visit.staff.displayName,
      service: visit.service,
    };
  }

  private async source(
    tx: Tx,
    ownerId: string,
    analysisId: string,
    area: VisualArea,
  ) {
    // A valid, current, independently reviewed self-analysis consent is always
    // required. A target photo or other report can never substitute for it.
    if (!areas.includes(area)) return null;
    const policy = photoPolicy(area);
    if (!policy) return null;
    const now = new Date();
    const row = await tx.mvpPhotoAnalysis.findFirst({
      where: {
        ownerId,
        id: analysisId,
        status: "PLAN",
        provider: "OPENAI",
        owner: { accountDeletedAt: null },
        model: { not: null },
        attempts: { gt: 0, lte: 3 },
        output: { not: Prisma.AnyNull },
        expiresAt: { gt: now },
        photo: {
          ownerId,
          revokedAt: null,
          deletedAt: null,
          expiresAt: { gt: now },
          consent: {
            ownerId,
            revokedAt: null,
            expiresAt: { gt: now },
            ...consentPolicy(policy, area),
          },
        },
      },
      select: {
        id: true,
        attempts: true,
        output: true,
        createdAt: true,
        expiresAt: true,
        photo: {
          select: { expiresAt: true, consent: { select: { expiresAt: true } } },
        },
      },
    });
    if (!row) return null;
    let plan;
    try {
      plan = validateVisualPlan(row.output, area);
    } catch {
      return null;
    }
    if (plan.status !== "PLAN") return null;
    const expiresAt = new Date(
      Math.min(
        row.expiresAt.getTime(),
        row.photo.expiresAt.getTime(),
        row.photo.consent.expiresAt.getTime(),
      ),
    );
    if (expiresAt <= now) return null;
    return {
      attempt: row.attempts,
      fingerprint: digest(JSON.stringify([area, row.attempts, row.output])),
      createdAt: row.createdAt,
      expiresAt,
      report: {
        observations: plan.observations,
        steps: plan.steps,
        limitations: plan.limitations,
        ...(plan.findings ? { findings: plan.findings } : {}),
      },
    };
  }

  private async project(tx: Tx, share: Share, owner: boolean) {
    const src = await this.source(
      tx,
      share.ownerId,
      share.analysisId,
      share.area as VisualArea,
    );
    const valid = Boolean(
      src &&
      src.attempt === share.sourceAttempt &&
      src.fingerprint === share.sourceHash &&
      share.expiresAt > new Date(),
    );
    if (!owner && (!valid || share.revokedAt || !currentSharingPolicy(share)))
      return null;
    return {
      id: share.id,
      area: share.area,
      businessId: share.businessId,
      appointmentId: share.appointmentId,
      serviceName: share.appointment.service.name,
      recipientId: share.recipientKey,
      recipientName: share.recipientName,
      acceptedAt: share.acceptedAt,
      expiresAt: share.expiresAt,
      revokedAt: share.revokedAt,
      sharingActive: valid && !share.revokedAt && currentSharingPolicy(share),
      ...(owner ? { sourceReportId: share.analysisId } : {}),
      report: valid ? src!.report : null,
      reviews: valid ? share.reviews : [],
    };
  }

  async options(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ): Promise<ExpertShareOptions> {
    enabled();
    return this.db.$transaction(async (tx: Tx) => {
      await this.lock(tx, user.id);
      const appointment = await this.appointment(
        tx,
        businessId,
        appointmentId,
        user.id,
      );
      const eligible = areas.filter((area) =>
        isCosmeticExpertAppointment(area, appointment.service),
      );
      // Reconcile the active grant under the same owner/appointment lock as
      // sharing. History already open on another device is not authoritative.
      const activeGrants = eligible.length
        ? await tx.visualExpertShare.findMany({
            where: {
              ownerId: user.id,
              businessId,
              appointmentId,
              expertUserId: appointment.expertId,
              recipientKey: appointment.recipientId,
              area: { in: eligible },
              revokedAt: null,
              expiresAt: { gt: new Date() },
              policyVersion: EXPERT_REVIEW_POLICY_VERSION,
              noticeHash,
            },
            select: {
              analysisId: true,
              area: true,
              sourceAttempt: true,
              sourceHash: true,
              expiresAt: true,
            },
            take: 50,
          })
        : [];
      const reports = [];
      for (const area of eligible) {
        const candidates = await tx.mvpPhotoAnalysis.findMany({
          where: {
            ownerId: user.id,
            status: "PLAN",
            expiresAt: { gt: new Date() },
            photo: { consent: { area, purpose: "SELF_ANALYSIS" } },
          },
          select: { id: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        });
        for (const candidate of candidates) {
          const src = await this.source(tx, user.id, candidate.id, area);
          if (src)
            reports.push({
              analysisId: candidate.id,
              area,
              sourceFingerprint: src.fingerprint,
              alreadyShared: activeGrants.some(
                (grant) =>
                  grant.analysisId === candidate.id &&
                  grant.area === area &&
                  grant.sourceAttempt === src.attempt &&
                  grant.sourceHash === src.fingerprint &&
                  grant.expiresAt > new Date(),
              ),
              createdAt: src.createdAt.toISOString(),
              expiresAt: src.expiresAt.toISOString(),
              report: src.report,
            });
        }
      }
      return {
        recipientId: appointment.recipientId,
        recipientName: appointment.recipientName,
        serviceName: appointment.service.name,
        reports,
      };
    });
  }

  async share(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    input: ShareExpertReviewDto,
  ) {
    enabled();
    if (
      input.accepted !== true ||
      input.policyVersion !== EXPERT_REVIEW_POLICY_VERSION
    )
      throw new BadRequestException("EXPERT_REVIEW_CONSENT_REQUIRED");
    return this.db.$transaction(async (tx: Tx) => {
      await this.lock(tx, user.id);
      const appointment = await this.appointment(
        tx,
        businessId,
        appointmentId,
        user.id,
      );
      if (
        appointment.recipientId !== input.expectedRecipientId ||
        !isCosmeticExpertAppointment(input.area, appointment.service)
      )
        unavailable();
      const src = await this.source(tx, user.id, input.analysisId, input.area);
      if (!src || src.fingerprint !== input.sourceFingerprint) unavailable();
      const prior = await tx.visualExpertShare.findUnique({
        where: {
          ownerId_requestId: { ownerId: user.id, requestId: input.requestId },
        },
        include: shareInclude,
      });
      const sameScope = (row: Share) =>
        row.businessId === businessId &&
        row.appointmentId === appointmentId &&
        row.expertUserId === appointment.expertId &&
        row.recipientKey === appointment.recipientId &&
        row.analysisId === input.analysisId &&
        row.area === input.area &&
        row.sourceHash === src.fingerprint &&
        currentSharingPolicy(row);
      if (prior) {
        if (!sameScope(prior) || prior.revokedAt)
          throw new ConflictException("EXPERT_REVIEW_REQUEST_REUSED");
        return this.project(tx, prior, true);
      }
      const existing = await tx.visualExpertShare.findFirst({
        where: {
          ownerId: user.id,
          analysisId: input.analysisId,
          businessId,
          appointmentId,
          expertUserId: appointment.expertId,
          recipientKey: appointment.recipientId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          policyVersion: EXPERT_REVIEW_POLICY_VERSION,
          noticeHash,
        },
        include: shareInclude,
      });
      if (existing && sameScope(existing))
        throw new ConflictException("EXPERT_REVIEW_ALREADY_SHARED");
      const count = await tx.visualExpertShare.count({
        where: {
          ownerId: user.id,
          businessId,
          appointmentId,
          expiresAt: { gt: new Date() },
        },
      });
      if (count >= 50) throw new ConflictException("EXPERT_REVIEW_SHARE_LIMIT");
      const created = await tx.visualExpertShare.create({
        data: {
          ownerId: user.id,
          analysisId: input.analysisId,
          businessId,
          appointmentId,
          expertUserId: appointment.expertId,
          recipientKey: appointment.recipientId,
          recipientName: appointment.recipientName,
          area: input.area,
          sourceAttempt: src.attempt,
          sourceHash: src.fingerprint,
          policyVersion: EXPERT_REVIEW_POLICY_VERSION,
          noticeHash,
          requestId: input.requestId,
          expiresAt: src.expiresAt,
        },
        include: shareInclude,
      });
      return this.project(tx, created, true);
    });
  }

  async mine(user: AuthenticatedUser, query: MineExpertReviewDto) {
    if (Boolean(query.businessId) !== Boolean(query.appointmentId))
      throw new BadRequestException("INVALID_APPOINTMENT_SCOPE");
    // Even if the rollout is disabled, the customer can list grants for
    // withdrawal. No provider is involved; expired source content is omitted.
    return this.db.$transaction(async (tx: Tx) => {
      await this.lock(tx, user.id);
      const where = {
        ownerId: user.id,
        ...(query.businessId
          ? { businessId: query.businessId, appointmentId: query.appointmentId }
          : {}),
        expiresAt: { gt: new Date() },
      };
      const anchor = query.after
        ? await tx.visualExpertShare.findFirst({
            where: { ...where, id: query.after },
            select: { id: true, acceptedAt: true },
          })
        : null;
      if (query.after && !anchor) unavailable();
      const rows = await tx.visualExpertShare.findMany({
        where: {
          ...where,
          ...(anchor
            ? {
                OR: [
                  { acceptedAt: { lt: anchor.acceptedAt } },
                  { acceptedAt: anchor.acceptedAt, id: { lt: anchor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ acceptedAt: "desc" }, { id: "desc" }],
        take: 51,
        include: shareInclude,
      });
      return {
        items: await Promise.all(
          rows.slice(0, 50).map((row) => this.project(tx, row, true)),
        ),
        nextCursor: rows.length > 50 ? rows[49]!.id : null,
      };
    });
  }

  async withdraw(user: AuthenticatedUser, shareId: string) {
    return this.db.$transaction(async (tx: Tx) => {
      await this.lock(tx, user.id);
      const share = await tx.visualExpertShare.findFirst({
        where: { id: shareId, ownerId: user.id },
        select: { revokedAt: true },
      });
      if (!share) unavailable();
      if (!share.revokedAt)
        await tx.visualExpertShare.updateMany({
          where: { id: shareId, ownerId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      return { revoked: true as const };
    });
  }

  private async expertScope(
    tx: Tx,
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    const initial = await tx.appointment.findFirst({
      where: { businessId, id: appointmentId },
      select: { customer: { select: { userId: true } } },
    });
    const ownerId = initial?.customer?.userId;
    if (!ownerId || ownerId === user.id) unavailable();
    await this.lock(tx, ownerId);
    const appointment = await this.appointment(
      tx,
      businessId,
      appointmentId,
      ownerId,
    );
    if (appointment.expertId !== user.id) unavailable();
    return { ownerId, appointment };
  }

  async assigned(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    enabled();
    return this.db.$transaction(async (tx: Tx) => {
      const { ownerId, appointment } = await this.expertScope(
        tx,
        user,
        businessId,
        appointmentId,
      );
      const rows = await tx.visualExpertShare.findMany({
        where: {
          ownerId,
          businessId,
          appointmentId,
          expertUserId: user.id,
          recipientKey: appointment.recipientId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          policyVersion: EXPERT_REVIEW_POLICY_VERSION,
          noticeHash,
        },
        include: shareInclude,
        orderBy: [{ acceptedAt: "desc" }, { id: "desc" }],
        take: 50,
      });
      const items = [];
      for (const row of rows) {
        if (
          !isCosmeticExpertAppointment(
            row.area as VisualArea,
            appointment.service,
          )
        )
          continue;
        const item = await this.project(tx, row, false);
        if (item) items.push(item);
      }
      return { items, nextCursor: null };
    });
  }

  async append(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    shareId: string,
    input: AppendExpertReviewDto,
  ) {
    enabled();
    const note = input.note.trim();
    if (
      !note ||
      note.length > 1000 ||
      !EXPERT_REVIEW_KINDS.includes(input.kind)
    )
      throw new BadRequestException("INVALID_EXPERT_REVIEW");
    assertMessageText(note);
    return this.db.$transaction(async (tx: Tx) => {
      const { ownerId, appointment } = await this.expertScope(
        tx,
        user,
        businessId,
        appointmentId,
      );
      const share = await tx.visualExpertShare.findFirst({
        where: {
          id: shareId,
          ownerId,
          businessId,
          appointmentId,
          expertUserId: user.id,
          recipientKey: appointment.recipientId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        include: shareInclude,
      });
      if (
        !share ||
        !isCosmeticExpertAppointment(
          share.area as VisualArea,
          appointment.service,
        ) ||
        !(await this.project(tx, share, false))
      )
        unavailable();
      const prior = await tx.visualExpertReview.findUnique({
        where: { shareId_requestId: { shareId, requestId: input.requestId } },
        select: reviewSelect,
      });
      if (prior) {
        if (prior.kind !== input.kind || prior.note !== note)
          throw new ConflictException("EXPERT_REVIEW_REQUEST_REUSED");
        return prior;
      }
      const ordinal = (share.reviews.at(-1)?.ordinal ?? 0) + 1;
      if (ordinal > 30)
        throw new ConflictException("EXPERT_REVIEW_HISTORY_LIMIT");
      return tx.visualExpertReview.create({
        data: {
          shareId,
          ordinal,
          kind: input.kind,
          note,
          requestId: input.requestId,
        },
        select: reviewSelect,
      });
    });
  }
}
