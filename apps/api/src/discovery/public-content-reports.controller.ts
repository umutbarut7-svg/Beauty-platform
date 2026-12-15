/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import {
  type Prisma,
  PublicContentDecision,
  PublicContentTarget,
} from "@prisma/client";
import { IsEnum } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MessageListQueryDto } from "../notifications/messaging.dto.js";

export class ReportPublicContentDto {
  @IsEnum(PublicContentTarget) target!: PublicContentTarget;
}

export class ReviewPublicContentDto {
  @IsEnum(PublicContentDecision) decision!: PublicContentDecision;
}

@Controller("businesses/:businessId/public-content-reports")
export class PublicContentReportsController {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}

  @Post()
  @Header("Cache-Control", "no-store")
  report(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ReportPublicContentDto,
  ) {
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, businessId);
      const business = await tx.business.findFirst({
        where: {
          id: businessId,
          status: "ACTIVE",
          isPublic: true,
          ...(dto.target === "RATINGS"
            ? { discoveryRatingsHidden: false, reviews: { some: {} } }
            : {}),
        },
        select: { id: true },
      });
      if (!business) throw new NotFoundException("Public content not found");

      const openKey = JSON.stringify([businessId, user.id, dto.target]);
      const existing = await tx.publicContentReport.findUnique({
        where: { openKey },
        select: { id: true, createdAt: true },
      });
      if (existing) return existing;
      const report = await tx.publicContentReport.create({
        data: {
          businessId,
          reporterUserId: user.id,
          target: dto.target,
          openKey,
        },
        select: { id: true, createdAt: true },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId: user.id,
          actorType: "USER",
          action: "PUBLIC_CONTENT_REPORTED",
          resourceType: "PublicContentReport",
          resourceId: report.id,
          result: "SUCCEEDED",
        },
      });
      return report;
    });
  }

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() q: MessageListQueryDto,
  ) {
    this.requireModerator(user);
    return this.db.publicContentReport.findMany({
      where: { businessId, reviewedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
      select: {
        id: true,
        target: true,
        createdAt: true,
        business: {
          select: {
            name: true,
            description: true,
            isPublic: true,
            discoveryRatingsHidden: true,
            _count: { select: { reviews: true } },
          },
        },
      },
    });
  }

  @Post(":reportId/review")
  @Header("Cache-Control", "no-store")
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("reportId", ResourceIdPipe) reportId: string,
    @Body() dto: ReviewPublicContentDto,
  ) {
    this.requireModerator(user);
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, businessId);
      const report = await tx.publicContentReport.findFirst({
        where: { id: reportId, businessId },
      });
      if (!report) throw new NotFoundException("Content report not found");
      if (report.decision === dto.decision) return { decision: dto.decision };
      if (report.reviewedAt)
        throw new ConflictException("Content report already reviewed");

      if (dto.decision === "HIDE")
        await tx.business.update({
          where: { id: businessId },
          data:
            report.target === "PORTFOLIO"
              ? { isPublic: false }
              : { discoveryRatingsHidden: true },
        });
      await tx.publicContentReport.update({
        where: { id: report.id },
        data: { decision: dto.decision, reviewedAt: new Date(), openKey: null },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId: user.id,
          actorType: "USER",
          action: "PUBLIC_CONTENT_REPORT_REVIEWED",
          resourceType: "PublicContentReport",
          resourceId: report.id,
          result: "SUCCEEDED",
          metadata: { decision: dto.decision, target: report.target },
        },
      });
      return { decision: dto.decision };
    });
  }

  private lock(tx: Prisma.TransactionClient, businessId: string) {
    const key = `public-content:${businessId}`;
    return tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
  }

  private requireModerator(user: AuthenticatedUser) {
    if (user.role !== "SUPER_ADMIN")
      throw new ForbiddenException("Moderation access denied");
  }
}
