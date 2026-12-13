/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash } from "node:crypto";
import { hasAsciiControlCharacters } from "@beauty-platform/types";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsString, Matches, MaxLength, MinLength } from "class-validator";
import type { Prisma } from "@prisma/client";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";

const draftKind = "ORZELL_AD_DRAFT_V1";
const select = {
  id: true,
  name: true,
  channels: true,
  status: true,
  budgetMinor: true,
  currency: true,
  qualificationRules: true,
} as const;
type Draft = Prisma.GrowthCampaignGetPayload<{ select: typeof select }>;

class CreateAdDraft {
  @IsIn(["META", "GOOGLE_ADS"]) channel!: "META" | "GOOGLE_ADS";
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsString() @MinLength(1) @MaxLength(500) copy!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) serviceId!: string;
  @IsString() @Matches(/^[1-9][0-9]{0,11}$/) budgetMinor!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,128}$/) requestId!: string;
}

function receipt(row: Draft) {
  const details = row.qualificationRules as { serviceId: string; copy: string };
  return {
    id: row.id,
    name: row.name,
    channel: row.channels[0],
    status: row.status,
    serviceId: details.serviceId,
    copy: details.copy,
    budgetMinor: row.budgetMinor?.toString(),
    currency: row.currency,
  };
}

@Injectable()
export class AdDraftService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const rows: Draft[] = await this.db.growthCampaign.findMany({
      where: {
        businessId,
        status: "DRAFT",
        qualificationRules: { path: ["kind"], equals: draftKind },
      },
      select,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return { businessId, items: rows.map(receipt) };
  }

  async create(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateAdDraft,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const name = dto.name.trim();
    const copy = dto.copy.trim();
    if (
      !name ||
      !copy ||
      hasAsciiControlCharacters(name + copy.replace(/[\t\n]/g, ""))
    )
      throw new BadRequestException("Invalid advertisement draft");
    const id =
      "ad-" +
      createHash("sha256")
        .update(JSON.stringify([businessId, user.id, dto.requestId]))
        .digest("hex")
        .slice(0, 48);
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))::text`;
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "growth:manage",
        tx,
      );
      const existing = await tx.growthCampaign.findUnique({
        where: { businessId_id: { businessId, id } },
        select,
      });
      if (existing) {
        const details = existing.qualificationRules as { kind?: string } | null;
        if (details?.kind !== draftKind)
          throw new ConflictException("Advertisement draft changed");
        const prior = receipt(existing);
        if (
          prior.status !== "DRAFT" ||
          prior.name !== name ||
          prior.copy !== copy ||
          prior.serviceId !== dto.serviceId ||
          prior.channel !== dto.channel ||
          prior.budgetMinor !== dto.budgetMinor
        )
          throw new ConflictException("Advertisement draft request changed");
        return { businessId, ...prior };
      }
      const [profile, service] = await Promise.all([
        tx.tenantGlobalizationProfile.findUnique({
          where: { businessId },
          select: { marketId: true, preferredCurrency: true },
        }),
        tx.service.findFirst({
          where: {
            id: dto.serviceId,
            businessId,
            isActive: true,
            isBookable: true,
            business: { isPublic: true, status: "ACTIVE" },
            category: { isActive: true },
          },
          select: { id: true, currency: true },
        }),
      ]);
      if (
        !profile ||
        !service ||
        profile.preferredCurrency !== service.currency
      )
        throw new NotFoundException(
          "Published service or tenant currency unavailable",
        );
      const row = await tx.growthCampaign.create({
        data: {
          id,
          businessId,
          marketId: profile.marketId,
          name,
          status: "DRAFT",
          channels: [dto.channel],
          budgetMinor: BigInt(dto.budgetMinor),
          currency: service.currency,
          audienceRules: {},
          qualificationRules: { kind: draftKind, serviceId: service.id, copy },
        },
        select,
      });
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          action: "growth.ad_draft.saved",
          resourceType: "GrowthCampaign",
          resourceId: id,
          result: "SUCCEEDED",
        },
        tx,
      );
      return { businessId, ...receipt(row) };
    });
  }
}

@Controller("businesses/:businessId/growth/ad-drafts")
@Throttle({ default: { limit: 12, ttl: 60_000 } })
export class AdDraftController {
  constructor(private readonly service: AdDraftService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.list(user, businessId);
  }

  @Post()
  @Header("Cache-Control", "no-store")
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: CreateAdDraft,
  ) {
    return this.service.create(user, businessId, dto);
  }
}
