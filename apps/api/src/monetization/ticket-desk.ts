/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { IsEmail, Matches, MaxLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MonetizationService } from "./monetization.service.js";

class GrantTicketAccessDto {
  @IsEmail() @MaxLength(254) email!: string;
}
class IssueServiceTicketDto {
  @Matches(/^[A-Z]{3}$/) expectedCurrency!: string;
}

@Controller("ticket-desk")
export class TicketDeskController {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly access: PermissionsService,
    private readonly finance: MonetizationService,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  async salons(@CurrentUser() user: AuthenticatedUser) {
    const grants = await this.db.ticketOperator.findMany({
      where: { userId: user.id, business: { status: "ACTIVE" } },
      select: {
        createdAt: true,
        business: { select: { id: true, name: true, timezone: true } },
      },
      orderBy: { businessId: "asc" },
    });
    return grants.map((grant) => ({
      ...grant.business,
      grantedAt: grant.createdAt.toISOString(),
    }));
  }

  @Get(":businessId/appointments")
  @Header("Cache-Control", "private, no-store")
  async appointments(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("after") after?: string,
  ) {
    const grant = await this.db.ticketOperator.findFirst({
      where: { businessId, userId: user.id, business: { status: "ACTIVE" } },
      select: { businessId: true },
    });
    if (!grant) throw new ForbiddenException("Ticket entry access denied");
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
    )
      throw new BadRequestException("Invalid appointment cursor");
    const anchor = after
      ? await this.db.appointment.findFirst({
          where: { id: after, businessId, status: "COMPLETED" },
          select: { id: true, startsAt: true },
        })
      : null;
    if (after && !anchor)
      throw new NotFoundException("Appointment page not found");
    const rows = await this.db.appointment.findMany({
      where: {
        businessId,
        status: "COMPLETED",
        ticket: null,
        ...(anchor
          ? {
              OR: [
                { startsAt: { lt: anchor.startsAt } },
                { startsAt: anchor.startsAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        startsAt: true,
        currency: true,
        service: { select: { name: true } },
        bookingLabel: true,
        staff: { select: { displayName: true } },
      },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: 21,
    });
    return {
      businessId,
      nextCursor: rows.length > 20 ? (rows[19]?.id ?? null) : null,
      items: rows
        .slice(0, 20)
        .map(
          (row: {
            id: string;
            startsAt: Date;
            currency: string;
            service: { name: string };
            bookingLabel: string | null;
            staff: { displayName: string } | null;
          }) => ({
            id: row.id,
            startsAt: row.startsAt,
            currency: row.currency,
            label: row.bookingLabel ?? row.service.name,
            professional: row.staff?.displayName ?? null,
          }),
        ),
    };
  }

  @Get(":businessId/receipts")
  @Header("Cache-Control", "private, no-store")
  async receipts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("appointmentId") appointmentId?: string,
  ) {
    if (
      appointmentId !== undefined &&
      (typeof appointmentId !== "string" ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(appointmentId))
    )
      throw new BadRequestException("Invalid appointment");
    const target = appointmentId ?? null;
    // A single snapshot checks the active grant and the issuing operator.
    // The null outer row distinguishes no receipts from a revoked grant.
    const rows = await this.db.$queryRaw<
      {
        ticketId: string | null;
        appointmentId: string | null;
        createdAt: Date | null;
      }[]
    >`
      SELECT receipt.* FROM "TicketOperator" g
      JOIN "Business" b ON b.id=g."businessId" AND b.status='ACTIVE'
      JOIN "User" u ON u.id=g."userId" AND u."accountDeletedAt" IS NULL
      LEFT JOIN LATERAL (
        SELECT t.id AS "ticketId", t."appointmentId", t."createdAt"
        FROM "AppointmentTicket" t
        WHERE t."businessId"=g."businessId" AND t."createdById"=g."userId"
          AND t."createdAt">=g."createdAt" AND t."appointmentId" IS NOT NULL
          AND (${target}::text IS NULL OR t."appointmentId"=${target}::text)
          AND EXISTS (
            SELECT FROM "AuditLog" a WHERE a."businessId"=g."businessId"
              AND a."actorType"='USER' AND a."actorId"=g."userId"
              AND a."resourceType"='AppointmentTicket' AND a."resourceId"=t.id
              AND a.action='financial.operator_service_ticket_issued' AND a.result='SUCCEEDED'
          )
        ORDER BY t."createdAt" DESC,t.id DESC LIMIT 5
      ) receipt ON TRUE
      WHERE g."businessId"=${businessId} AND g."userId"=${user.id}
      ORDER BY receipt."createdAt" DESC,receipt."ticketId" DESC
    `;
    if (!rows.length)
      throw new ForbiddenException("Ticket entry access denied");
    return { businessId, items: rows.filter((row) => row.ticketId !== null) };
  }

  @Post(":businessId/appointments/:appointmentId")
  @Header("Cache-Control", "private, no-store")
  issue(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: IssueServiceTicketDto,
  ) {
    return this.finance.issueOperatorServiceTicket(
      user,
      businessId,
      appointmentId,
      dto.expectedCurrency,
    );
  }

  private async assertOwner(
    user: AuthenticatedUser,
    businessId: string,
    db: PrismaService,
  ) {
    const role = await this.access.businessRoleFor(
      user,
      businessId,
      "member:manage",
      db,
    );
    if (role !== "BUSINESS_OWNER" && role !== "SUPER_ADMIN")
      throw new ForbiddenException("Business owner access required");
  }

  @Get(":businessId/operators")
  @Header("Cache-Control", "private, no-store")
  async operators(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    await this.assertOwner(user, businessId, this.db);
    const grants = await this.db.ticketOperator.findMany({
      where: { businessId, user: { accountDeletedAt: null } },
      select: { createdAt: true, user: { select: { id: true, email: true } } },
      orderBy: { userId: "asc" },
    });
    return {
      businessId,
      items: grants.map((item) => ({
        ...item.user,
        grantedAt: item.createdAt.toISOString(),
      })),
    };
  }

  @Post(":businessId/operators")
  @Header("Cache-Control", "private, no-store")
  grant(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: GrantTicketAccessDto,
  ) {
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.assertOwner(user, businessId, tx);
      const target = await tx.user.findUnique({
        where: { email: dto.email.trim().toLowerCase() },
        select: { id: true, role: true, accountDeletedAt: true },
      });
      if (!target || target.accountDeletedAt)
        throw new NotFoundException("Active account not found");
      const membership = await tx.businessMember.findUnique({
        where: { userId_businessId: { userId: target.id, businessId } },
        select: { id: true },
      });
      if (membership || target.role === "SUPER_ADMIN")
        throw new ConflictException(
          "Account already has wider business access",
        );
      const result = await tx.ticketOperator.createMany({
        data: { businessId, userId: target.id },
        skipDuplicates: true,
      });
      if (result.count)
        await this.audit(
          tx,
          user,
          businessId,
          target.id,
          "financial.ticket_operator_granted",
        );
      return { businessId, userId: target.id, enabled: true };
    });
  }

  @Delete(":businessId/operators/:userId")
  @Header("Cache-Control", "private, no-store")
  revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("userId", ResourceIdPipe) userId: string,
    @Query("grantedAt") grantedAt?: string,
  ) {
    if (
      grantedAt !== undefined &&
      (typeof grantedAt !== "string" ||
        !Number.isFinite(Date.parse(grantedAt)) ||
        new Date(grantedAt).toISOString() !== grantedAt)
    )
      throw new BadRequestException("Invalid grant period");
    return this.db.$transaction(async (tx: PrismaService) => {
      await this.assertOwner(user, businessId, tx);
      const result = await tx.ticketOperator.deleteMany({
        where: {
          businessId,
          userId,
          ...(grantedAt ? { createdAt: new Date(grantedAt) } : {}),
        },
      });
      if (grantedAt && !result.count)
        throw new ConflictException("Ticket access changed");
      if (result.count)
        await this.audit(
          tx,
          user,
          businessId,
          userId,
          "financial.ticket_operator_revoked",
        );
      return { businessId, userId, enabled: false };
    });
  }

  private audit(
    tx: PrismaService,
    user: AuthenticatedUser,
    businessId: string,
    userId: string,
    action: string,
  ) {
    return tx.auditLog.create({
      data: {
        businessId,
        actorId: user.id,
        actorType: "USER",
        action,
        resourceType: "TicketOperator",
        resourceId: userId,
        result: "SUCCEEDED",
      },
    });
  }
}
