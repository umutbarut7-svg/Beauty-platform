/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { expertConsultationFields } from "@beauty-platform/types";
import { googleRatingFor } from "../discovery/google-rating.js";
import { publicAvatar } from "../businesses/staff-public-avatar.js";
import { publicPortfolio } from "../discovery/public-portfolio.js";
import { passportProducts } from "./passport-products.js";
import { inventoryEnabled } from "../inventory/inventory-policy.js";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { AppointmentsService } from "../appointments/appointments.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { requestContext } from "../infrastructure/request-context.js";
import type {
  ResultDto,
  StaffRatingDto,
  SatisfactionDto,
  OwnCancellationDto,
} from "./mvp.dto.js";
import { VisualService } from "./visual.service.js";
import { VerificationService } from "./verification.service.js";
import { RedisWakeupService } from "../infrastructure/redis-wakeup.service.js";

export const resultSelect = {
  id: true,
  businessId: true,
  appointmentId: true,
  summary: true,
  createdAt: true,
  satisfaction: { select: { outcome: true, createdAt: true } },
} as const;

const publicStaffSelect = {
  id: true,
  displayName: true,
  title: true,
  portfolioLinks: true,
  portfolioApprovedAt: true,
  portfolioApprovedBy: true,
  publicAvatarUrl: true,
  publicAvatarApprovedAt: true,
  publicAvatarApprovedBy: true,
  locations: { select: { locationId: true } },
  services: {
    where: { isActive: true },
    select: { serviceId: true },
  },
} satisfies Prisma.StaffSelect;

type PublicStaffRow = Prisma.StaffGetPayload<{
  select: typeof publicStaffSelect;
}>;

@Injectable()
export class MvpService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly appointments: AppointmentsService,
    private readonly permissions: PermissionsService,
    @Optional() @Inject(VisualService) private readonly visual?: VisualService,
    @Optional()
    @Inject(VerificationService)
    private readonly verification?: VerificationService,
    @Optional()
    @Inject(RedisWakeupService)
    private readonly wakeup?: RedisWakeupService,
  ) {}

  capabilities() {
    return {
      version: "v1",
      redis: this.wakeup?.status() ?? {
        enabled: false,
        ready: false,
        durableStore: "POSTGRESQL",
        fallback: "POSTGRES_POLLING",
      },
      enabled: process.env.STAGE33_MVP_ENABLED === "true",
      privatePhotos: this.visual?.capability() ?? {
        available: false,
        reason: "PRIVATE_STORAGE_AND_REVIEWED_OWNER_CONSENT_REQUIRED",
      },
      visualAnalysis: this.visual?.capability() ?? {
        available: false,
        reason: "REVIEWED_POLICY_AND_PROVIDER_REQUIRED",
      },
      matching: {
        provider: "DATABASE",
        semanticVectorAvailable: false,
        semanticEndpoint: "VISUAL_PLAN_OR_BUSINESS_CONSOLE",
        configurationOnly: true,
      },
      verification: this.verification?.policy() ?? {
        automatic: false,
        reason: "REVIEWED_BUSINESS_VERIFICATION_POLICY_REQUIRED",
      },
    };
  }
  private enabled() {
    if (process.env.STAGE33_MVP_ENABLED !== "true")
      throw new ServiceUnavailableException("MVP_FEATURE_DISABLED");
  }
  async catalog(businessId: string) {
    this.enabled();
    const business = await this.db.business.findFirst({
      where: { id: businessId, status: "ACTIVE", isPublic: true },
      select: {
        id: true,
        name: true,
        isVerified: true,
        timezone: true,
        description: true,
        logoUrl: true,
        coverImageUrl: true,
        services: {
          where: { isActive: true, isBookable: true },
          select: {
            id: true,
            name: true,
            description: true,
            price: true,
            currency: true,
            durationMinutes: true,
            serviceGroup: true,
            subgroup: true,
            series: true,
            modelName: true,
            catalogPhotoUrl: true,
            measure: true,
            categoryId: true,
          },
          take: 100,
        },
        locations: {
          where: { isActive: true },
          select: { id: true, name: true, city: true },
          take: 50,
        },
        staff: {
          where: { isActive: true, acceptsBookings: true },
          select: publicStaffSelect,
          take: 100,
        },
      },
    });
    if (!business) throw new NotFoundException("Public business not found");
    return {
      ...business,
      staff: business.staff.map((person: PublicStaffRow) => {
        const portrait = publicAvatar(person, business.isVerified === true);
        return {
          id: person.id,
          displayName: person.displayName,
          title: person.title,
          locations: person.locations,
          services: person.services,
          portfolioLinks: publicPortfolio(person),
          ...(portrait ? { publicAvatarUrl: portrait } : {}),
        };
      }),
      inventoryAvailable: inventoryEnabled(),
    };
  }
  async ownAssistantBusinesses(user: AuthenticatedUser) {
    this.enabled();
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    const rows: Array<{
      businessId: string;
      business: { name: string; timezone: string };
    }> = await this.db.businessCustomer.findMany({
      where: {
        userCustomer: { userId: user.id },
        archivedAt: null,
        mergedIntoId: null,
        business: { status: "ACTIVE", isPublic: true },
      },
      select: {
        businessId: true,
        business: { select: { name: true, timezone: true } },
      },
      orderBy: [{ businessId: "asc" }, { id: "asc" }],
      take: 101,
    });
    if (rows.length > 100)
      throw new ConflictException("Assistant business selection limit");
    const counts = new Map<string, number>();
    for (const row of rows)
      counts.set(row.businessId, (counts.get(row.businessId) ?? 0) + 1);
    return {
      actorId: user.id,
      items: rows
        .filter((row) => counts.get(row.businessId) === 1)
        .map((row) => ({
          businessId: row.businessId,
          name: row.business.name,
          timezone: row.business.timezone,
        })),
    };
  }
  async rateStaff(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    input: StaffRatingDto,
  ) {
    this.enabled();
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    if (!Number.isInteger(input.score) || input.score < 1 || input.score > 5)
      throw new BadRequestException("Invalid score");
    // Scope and assignment are checked at insertion time. Retries cannot change a score.
    const rows = await this.db.$queryRaw<{ score: number }[]>`
      INSERT INTO "StaffRating" ("appointmentId","businessId","staffId","score")
      SELECT a.id,a."businessId",a."staffId",${input.score}::integer
      FROM "Appointment" a JOIN "Customer" c ON c.id=a."customerId"
      JOIN "Staff" s ON s.id=a."staffId" AND s."businessId"=a."businessId"
      WHERE a.id=${appointmentId} AND a."businessId"=${businessId}
        AND a."staffId"=${input.staffId} AND c."userId"=${user.id}
        AND a.status='COMPLETED' AND s."userId" IS DISTINCT FROM c."userId"
      FOR UPDATE OF a
      ON CONFLICT ("appointmentId") DO UPDATE SET score="StaffRating".score
      WHERE "StaffRating".score=EXCLUDED.score AND "StaffRating"."staffId"=EXCLUDED."staffId"
      RETURNING score`;
    if (!rows.length)
      throw new ConflictException("Rating unavailable or already recorded");
    return {
      appointmentId,
      businessId,
      staffId: input.staffId,
      score: rows[0]!.score,
    };
  }
  async ownBookings(user: AuthenticatedUser, after?: string) {
    this.enabled();
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
    )
      throw new BadRequestException("Invalid booking cursor");
    const scope = { customer: { userId: user.id } };
    const anchor = after
      ? await this.db.appointment.findFirst({
          where: { ...scope, id: after },
          select: { id: true, startsAt: true },
        })
      : null;
    if (after && !anchor)
      throw new NotFoundException("Booking cursor not found");
    const select = {
      id: true,
      businessId: true,
      status: true,
      startsAt: true,
      endsAt: true,
      updatedAt: true,
      price: true,
      currency: true,
      business: { select: { name: true, timezone: true } },
      serviceId: true,
      bookingLabel: true,
      customerNote: true,
      requestedProducts: true,
      staffId: true,
      staff: { select: { displayName: true } },
      staffRating: { select: { score: true, staffId: true } },
      locationId: true,
      service: { select: { name: true } },
      location: { select: { name: true } },
    } as const;
    const rows = await this.db.appointment.findMany({
      where: {
        ...scope,
        ...(anchor
          ? {
              OR: [
                { startsAt: { lt: anchor.startsAt } },
                { startsAt: anchor.startsAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      select,
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: 51,
    });
    const items: Array<
      Prisma.AppointmentGetPayload<{ select: typeof select }>
    > = rows.slice(0, 50);
    const pilot = items.find(
      (x) =>
        x.status === "COMPLETED" &&
        x.businessId === process.env.ORZELL_GOOGLE_PLACES_PILOT_BUSINESS_ID &&
        x.locationId &&
        x.locationId === process.env.ORZELL_GOOGLE_PUBLIC_RATING_LOCATION_ID,
    );
    const branch =
      pilot && process.env.ORZELL_GOOGLE_PUBLIC_RATING_ENABLED === "true"
        ? await this.db.business.findFirst({
            where: { id: pilot.businessId, status: "ACTIVE" },
            select: {
              discoveryRatingsHidden: true,
              locations: {
                where: { isActive: true },
                take: 2,
                select: { id: true },
              },
            },
          })
        : null;
    const google =
      pilot && branch
        ? await googleRatingFor({
            id: pilot.businessId,
            locations: branch.locations,
            ratingsHidden: branch.discoveryRatingsHidden,
          })
        : {};
    return {
      actorId: user.id,
      items: items.map(
        ({
          serviceId,
          staffId,
          staff,
          staffRating,
          locationId,
          customerNote,
          ...row
        }) => ({
          ...expertConsultationFields(customerNote),
          ...(pilot &&
          row.status === "COMPLETED" &&
          row.businessId === pilot.businessId &&
          locationId === pilot.locationId
            ? google
            : {}),
          ...(row.status === "COMPLETED" && staffId && staff
            ? {
                staffName: staff.displayName,
                staffScore:
                  staffRating?.staffId === staffId ? staffRating.score : null,
              }
            : {}),
          ...row,
          ...(row.bookingLabel
            ? { combinedVisit: true, service: { name: row.bookingLabel } }
            : {}),
          ...(row.status === "COMPLETED" ? { serviceId, staffId } : {}),
        }),
      ),
      nextCursor: rows.length > 50 ? items.at(-1)!.id : null,
    };
  }
  async ownResult(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    this.enabled();
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    const appointment = await this.db.appointment.findFirst({
      where: { businessId, id: appointmentId, customer: { userId: user.id } },
      select: { status: true },
    });
    if (!appointment) throw new NotFoundException("Appointment not found");
    const result =
      appointment.status === "COMPLETED"
        ? await this.db.beautyJobResult.findFirst({
            where: {
              businessId,
              appointmentId,
              appointment: {
                customer: { userId: user.id },
                status: "COMPLETED",
              },
            },
            select: resultSelect,
          })
        : null;
    return { actorId: user.id, businessId, appointmentId, result };
  }
  async ownCancel(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: OwnCancellationDto,
  ) {
    this.enabled();
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    const updated = await this.appointments.cancelOwnConfirmed(
      user,
      businessId,
      appointmentId,
      dto.expectedStatus,
      dto.expectedUpdatedAt,
    );
    return {
      actorId: user.id,
      businessId,
      appointmentId,
      status: updated.status,
    };
  }
  async bookings(user: AuthenticatedUser) {
    this.enabled();
    return {
      version: "v1",
      items: await this.db.appointment.findMany({
        where: { customer: { userId: user.id } },
        select: {
          id: true,
          businessId: true,
          status: true,
          startsAt: true,
          endsAt: true,
          price: true,
          currency: true,
          service: { select: { name: true } },
          location: { select: { name: true } },
        },
        orderBy: [{ startsAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
    };
  }
  async getResult(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    this.enabled();
    await this.appointments.get(user, businessId, appointmentId);
    const result = await this.db.beautyJobResult.findUnique({
      where: { businessId_appointmentId: { businessId, appointmentId } },
      select: resultSelect,
    });
    return {
      version: "v1",
      status: result ? "AVAILABLE" : "NOT_RECORDED",
      result,
    };
  }
  async recordResult(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    input: ResultDto,
  ) {
    this.enabled();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:read",
    );
    // Existing appointment actorScope restricts STAFF to the assigned member.
    await this.appointments.get(user, businessId, appointmentId);
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-result:${businessId}:${appointmentId}`,
      );
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-key:${businessId}:${input.idempotencyKey}`,
      );
      const appointment = await tx.appointment.findFirst({
        where: { id: appointmentId, businessId },
        select: { status: true },
      });
      if (!appointment) throw new NotFoundException("Appointment not found");
      if (appointment.status !== "COMPLETED")
        throw new ConflictException("A completed beauty job is required");
      const prior = await tx.beautyJobResult.findFirst({
        where: {
          businessId,
          OR: [{ appointmentId }, { idempotencyKey: input.idempotencyKey }],
        },
      });
      if (prior) {
        if (
          prior.appointmentId !== appointmentId ||
          prior.idempotencyKey !== input.idempotencyKey ||
          prior.summary !== input.summary ||
          prior.recordedById !== user.id
        )
          throw new ConflictException(
            "Immutable result or conflicting idempotency key",
          );
        return tx.beautyJobResult.findUnique({
          where: { id: prior.id },
          select: resultSelect,
        });
      }
      const result = await tx.beautyJobResult.create({
        data: {
          businessId,
          appointmentId,
          summary: input.summary,
          recordedById: user.id,
          idempotencyKey: input.idempotencyKey,
        },
        select: resultSelect,
      });
      await this.audit(
        tx,
        user,
        businessId,
        "mvp.result.recorded",
        result.id,
        input.idempotencyKey,
      );
      return result;
    });
  }
  async satisfy(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    input: SatisfactionDto,
  ) {
    this.enabled();
    // Super-admin and business permissions never confer the customer's voice.
    const owned = await this.db.appointment.findFirst({
      where: { id: appointmentId, businessId, customer: { userId: user.id } },
      select: { id: true, status: true },
    });
    if (!owned)
      throw new ForbiddenException(
        "Only the booking customer can record satisfaction",
      );
    if (owned.status !== "COMPLETED")
      throw new ConflictException("A completed beauty job is required");
    const value = await this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-result:${businessId}:${appointmentId}`,
      );
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-key:${businessId}:${input.idempotencyKey}`,
      );
      const result = await tx.beautyJobResult.findUnique({
        where: { businessId_appointmentId: { businessId, appointmentId } },
      });
      if (!result) throw new ConflictException("A recorded result is required");
      const prior = await tx.beautyJobSatisfaction.findFirst({
        where: {
          businessId,
          OR: [
            { resultId: result.id },
            { idempotencyKey: input.idempotencyKey },
          ],
        },
      });
      if (prior) {
        if (
          prior.resultId !== result.id ||
          prior.outcome !== input.outcome ||
          prior.idempotencyKey !== input.idempotencyKey ||
          prior.customerUserId !== user.id
        )
          throw new ConflictException(
            "Immutable satisfaction or conflicting idempotency key",
          );
        return { outcome: prior.outcome, createdAt: prior.createdAt };
      }
      const entry = await tx.beautyJobSatisfaction.create({
        data: {
          businessId,
          resultId: result.id,
          customerUserId: user.id,
          ...input,
        },
        select: { id: true, outcome: true, createdAt: true },
      });
      await this.audit(
        tx,
        user,
        businessId,
        "mvp.satisfaction.recorded",
        entry.id,
        input.idempotencyKey,
      );
      await tx.backgroundJob.upsert({
        where: {
          businessId_type_idempotencyKey: {
            businessId,
            type: "MVP_PASSPORT_PUBLISH_V1",
            idempotencyKey: result.id,
          },
        },
        create: {
          businessId,
          type: "MVP_PASSPORT_PUBLISH_V1",
          idempotencyKey: result.id,
          payload: { resultId: result.id },
          actorId: user.id,
          correlationId: requestContext.get()?.requestId ?? randomUUID(),
        },
        update: {},
      });
      return { outcome: entry.outcome, createdAt: entry.createdAt };
    });
    await this.wakeup?.notify();
    return value;
  }
  async passport(user: AuthenticatedUser, after?: string) {
    this.enabled();
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
    )
      throw new BadRequestException("Invalid passport cursor");
    const scope = {
      passportPublishedAt: { not: null },
      appointment: {
        customer: { userId: user.id },
        status: "COMPLETED" as const,
      },
    };
    const anchor = after
      ? await this.db.beautyJobResult.findFirst({
          where: { ...scope, id: after },
          select: { id: true, appointment: { select: { startsAt: true } } },
        })
      : null;
    if (after && !anchor)
      throw new NotFoundException("Passport cursor not found");
    const rows = await this.db.beautyJobResult.findMany({
      where: {
        ...scope,
        ...(anchor
          ? {
              OR: [
                {
                  appointment: {
                    startsAt: { lt: anchor.appointment.startsAt },
                  },
                },
                {
                  appointment: { startsAt: anchor.appointment.startsAt },
                  id: { lt: anchor.id },
                },
              ],
            }
          : {}),
      },
      select: {
        ...resultSelect,
        appointment: {
          select: {
            startsAt: true,
            completedAt: true,
            bookingTimezone: true,
            bookingLabel: true,
            materialMovements: {
              where: {
                direction: "OUT",
                product: { isPublic: true, isActive: true },
                operation: {
                  response: { path: ["kind"], equals: "APPOINTMENT_MATERIAL" },
                },
              },
              orderBy: { id: "asc" },
              take: 50,
              select: {
                productId: true,
                product: {
                  select: { name: true, isActive: true, isPublic: true },
                },
                operation: { select: { response: true } },
              },
            },
            serviceId: true,
            staffId: true,
            service: { select: { name: true } },
            business: { select: { name: true, timezone: true } },
          },
        },
      },
      orderBy: [{ appointment: { startsAt: "desc" } }, { id: "desc" }],
      take: 51,
    });
    const items = rows.slice(0, 50).map(({ appointment, ...row }) => {
      const {
        materialMovements,
        bookingLabel,
        bookingTimezone,
        business,
        ...visit
      } = appointment ?? {};
      const products = inventoryEnabled()
        ? passportProducts(row.appointmentId, materialMovements ?? [])
        : [];
      return {
        ...row,
        appointment: {
          ...visit,
          ...(business
            ? {
                business: { name: business.name },
                timezone: bookingTimezone ?? business.timezone,
              }
            : {}),
          ...(bookingLabel
            ? {
                service: { name: bookingLabel },
                combinedVisit: true,
              }
            : {}),
          ...(products.length ? { products } : {}),
        },
      };
    });
    return {
      version: "v1",
      status: items.length ? "AVAILABLE" : "NO_RECORDED_RESULTS",
      items,
      nextCursor: rows.length > 50 ? items.at(-1)!.id : null,
    };
  }
  private audit(
    tx: PrismaService,
    user: AuthenticatedUser,
    businessId: string,
    action: string,
    resourceId: string,
    key: string,
  ) {
    return tx.auditLog.create({
      data: {
        businessId,
        actorId: user.id,
        actorType: user.role,
        action,
        resourceType:
          action === "mvp.satisfaction.recorded"
            ? "BeautyJobSatisfaction"
            : "BeautyJobResult",
        resourceId,
        correlationId: requestContext.get()?.requestId ?? randomUUID(),
        metadata: { idempotencyKey: key, version: "v1" },
        result: "SUCCEEDED",
      },
    });
  }
}
