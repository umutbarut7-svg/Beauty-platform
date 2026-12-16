/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  Equals,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { DiscoveryService } from "./discovery.service.js";
import { normalizeSearchText } from "./search-normalization.js";

const SERVICE_ONLY = "SERVICE_ONLY";
class CreateResultDemandDto {
  @IsString() @MaxLength(120) service!: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  resultSkill?: string;
  @IsString() @MaxLength(100) city!: string;
  @Equals(true) consent!: true;
  @IsOptional() @IsBoolean() notifyInApp?: boolean;
}

@Injectable()
export class CustomerResultDemandService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly discovery: DiscoveryService,
  ) {}

  async create(user: AuthenticatedUser, input: CreateResultDemandDto) {
    this.authorize(user);
    const service = normalizeSearchText(input.service);
    const city = normalizeSearchText(input.city);
    if (
      input.consent !== true ||
      !service ||
      !city ||
      input.resultSkill === SERVICE_ONLY
    )
      throw new BadRequestException("Service, city and consent are required");

    const scope = {
      ownerId: user.id,
      service,
      resultSkill: input.resultSkill ?? SERVICE_ONLY,
      city,
    };
    // Existing records are never silently re-enabled by a duplicate submission.
    await this.db.customerResultDemand.createMany({
      data: {
        ...scope,
        ...(input.notifyInApp === true ? { autoCheckAt: new Date() } : {}),
      },
      skipDuplicates: true,
    });
    const request = await this.db.customerResultDemand.findUniqueOrThrow({
      where: { ownerId_service_resultSkill_city: scope },
      select: { id: true },
    });
    return { id: request.id, status: "PENDING" as const };
  }

  async list(user: AuthenticatedUser) {
    this.authorize(user);
    const requests = await this.db.customerResultDemand.findMany({
      where: { ownerId: user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
      select: {
        id: true,
        service: true,
        resultSkill: true,
        city: true,
        matchNoticeAt: true,
      },
    });
    if (!requests.length) return [];
    const signals: { sourceEntityId: string; reviewedAt: Date | null }[] =
      await this.db.marketplaceDemandSignal.findMany({
        where: {
          sourceEntityType: "CUSTOMER_RESULT_DEMAND",
          sourceEntityId: { in: requests.map(({ id }) => id) },
        },
        select: { sourceEntityId: true, reviewedAt: true },
      });
    const found = new Set(signals.map(({ sourceEntityId }) => sourceEntityId));
    const reviewed = new Set(
      signals
        .filter(({ reviewedAt }) => reviewedAt)
        .map(({ sourceEntityId }) => sourceEntityId),
    );
    return requests.map((request) => ({
      id: request.id,
      service: request.service,
      city: request.city,
      resultSkill: request.resultSkill,
      ...(request.matchNoticeAt
        ? { matchNoticeAt: request.matchNoticeAt }
        : {}),
      status: reviewed.has(request.id)
        ? ("REVIEWED" as const)
        : found.has(request.id)
          ? ("OPTIONS_FOUND" as const)
          : ("PENDING" as const),
    }));
  }

  async check(user: AuthenticatedUser, id: string) {
    this.authorize(user);
    const request = await this.db.customerResultDemand.findFirst({
      where: { id, ownerId: user.id },
      select: { service: true, city: true, resultSkill: true },
    });
    if (!request) throw new NotFoundException("Demand not found");
    const result = await this.matchRequest(id, request, undefined, user.id);
    return { ...result, city: request.city };
  }

  // This is a platform-owned in-app inbox, not a business notification.
  // Only the demand owner sees these records; no external delivery is implied.
  async notices(user: AuthenticatedUser) {
    this.authorize(user);
    const scope = { ownerId: user.id, matchNoticeAt: { not: null } };
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const items = await tx.customerResultDemand.findMany({
          where: scope,
          orderBy: [{ matchNoticeAt: "desc" }, { id: "desc" }],
          take: 50,
          select: { id: true, matchNoticeAt: true, matchNoticeReadAt: true },
        });
        const unreadCount = await tx.customerResultDemand.count({
          where: { ...scope, matchNoticeReadAt: null },
        });
        return {
          items: items.map((row) => ({
            id: row.id,
            category: "DEMAND" as const,
            createdAt: row.matchNoticeAt,
            readAt: row.matchNoticeReadAt,
            title: "Talebinize uygun seçenek bulundu",
            body: "Güncel seçenekleri görmek için kayıtlı talebinizi kontrol edin.",
          })),
          unreadCount,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async markNoticeRead(user: AuthenticatedUser, id: string) {
    this.authorize(user);
    const scope = { id, ownerId: user.id, matchNoticeAt: { not: null } };
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.customerResultDemand.updateMany({
        where: { ...scope, matchNoticeReadAt: null },
        data: { matchNoticeReadAt: new Date() },
      });
      const row = await tx.customerResultDemand.findFirst({
        where: scope,
        select: { id: true, matchNoticeReadAt: true },
      });
      if (!row) throw new NotFoundException("Demand notice not found");
      return { id: row.id, readAt: row.matchNoticeReadAt };
    });
  }

  async stopAutoCheck(user: AuthenticatedUser, id: string) {
    this.authorize(user);
    const updated = await this.db.customerResultDemand.updateMany({
      where: { id, ownerId: user.id },
      data: { autoCheckAt: null, matchNoticeAt: null, matchNoticeReadAt: null },
    });
    if (!updated.count) throw new NotFoundException("Demand not found");
    return { id };
  }

  async remove(user: AuthenticatedUser, id: string) {
    this.authorize(user);
    await this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          "customer-demand:" + id,
        );
        const deleted = await tx.customerResultDemand.deleteMany({
          where: { id, ownerId: user.id },
        });
        if (deleted.count !== 1)
          throw new NotFoundException("Demand not found");
        await tx.marketplaceDemandSignal.deleteMany({
          where: {
            sourceEntityType: "CUSTOMER_RESULT_DEMAND",
            sourceEntityId: id,
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    return { id, removed: true };
  }

  async processAutoCheck() {
    const [claim] = (await this.db.$queryRawUnsafe(
      `UPDATE "CustomerResultDemand" SET "autoCheckAt" = NOW() + INTERVAL '24 hours',
         "autoCheckAttempts" = "autoCheckAttempts" + 1
       WHERE id = (SELECT d.id FROM "CustomerResultDemand" d
         WHERE d."autoCheckAt" <= NOW() AND d."autoCheckAttempts" < 7
         AND d."matchNoticeAt" IS NULL
         ORDER BY d."autoCheckAt", d.id FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING id, "ownerId", service, city, "resultSkill", "autoCheckAttempts"`,
    )) as {
      id: string;
      ownerId: string;
      service: string;
      city: string;
      resultSkill: string;
      autoCheckAttempts: number;
    }[];
    if (claim)
      await this.matchRequest(claim.id, claim, {
        ownerId: claim.ownerId,
        attempt: claim.autoCheckAttempts,
      });
  }

  private async matchRequest(
    id: string,
    request: { service: string; city: string; resultSkill: string },
    claim?: { ownerId: string; attempt: number },
    manualOwner?: string,
  ) {
    const waitingForOpening = request.resultSkill === SERVICE_ONLY;
    const result = await this.discovery.match(
      {
        source: "TEXT",
        service: request.service,
        city: request.city,
        ...(waitingForOpening
          ? { entityType: "SERVICE" as const }
          : { verifiedResultSkill: request.resultSkill }),
        limit: 10,
      },
      waitingForOpening,
    );
    const eligible = result.items.filter(
      (item) =>
        item.professionals.length &&
        item.services.length &&
        (!waitingForOpening || Boolean(item.nextAvailabilityAt)),
    );
    if (result.meta.noMatch || !eligible.length)
      return { id, status: "PENDING" as const, items: [] };
    // The business demand panel receives no owner information or customer text.
    const signalData = {
      skipDuplicates: true,
      data: eligible.map((item) => ({
        businessId: item.businessId,
        idempotencyKey: `result-demand:${id}`,
        signalType: "UNFULFILLED_DEMAND",
        source: "OBSERVED",
        sourceEntityType: "CUSTOMER_RESULT_DEMAND",
        sourceEntityId: id,
        serviceId:
          item.services.length === 1 ? item.services[0]?.id : undefined,
        timeWindow: "ROLLING_30_DAYS",
        value: 1,
        evidence: {},
        confidence: 1,
        freshness: 1,
        observedAt: new Date(),
        dataState: "AVAILABLE",
        calculationVersion: "marketplace-liquidity-v1",
      })),
    };
    if (!claim) {
      if (!manualOwner) throw new ForbiddenException("Demand owner required");
      await this.db.$transaction(
        async (tx: PrismaService) => {
          await tx.$queryRawUnsafe(
            "SELECT pg_advisory_xact_lock(hashtext($1))::text",
            "customer-demand:" + id,
          );
          const own = await tx.customerResultDemand.findFirst({
            where: { id, ownerId: manualOwner },
            select: { id: true },
          });
          if (!own) throw new NotFoundException("Demand not found");
          await tx.marketplaceDemandSignal.createMany(signalData);
        },
        { isolationLevel: "Serializable" },
      );
    } else {
      await this.db.$transaction(async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          "customer-demand:" + id,
        );
        const updated = await tx.customerResultDemand.updateMany({
          where: {
            id,
            ownerId: claim.ownerId,
            autoCheckAt: { not: null },
            autoCheckAttempts: claim.attempt,
            matchNoticeAt: null,
          },
          data: {
            matchNoticeAt: new Date(),
            matchNoticeReadAt: null,
            autoCheckAt: null,
          },
        });
        if (updated.count)
          await tx.marketplaceDemandSignal.createMany(signalData);
      });
    }
    return { id, status: "OPTIONS_AVAILABLE" as const, items: eligible };
  }

  private authorize(user: AuthenticatedUser) {
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer access required");
  }
}

@Controller("discovery/result-demands")
@Throttle({ default: { limit: 10, ttl: 60_000 } })
export class CustomerResultDemandController {
  constructor(private readonly demands: CustomerResultDemandService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateResultDemandDto,
  ) {
    return this.demands.create(user, input);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.demands.list(user);
  }

  @Get("notices")
  @Header("Cache-Control", "no-store")
  notices(@CurrentUser() user: AuthenticatedUser) {
    return this.demands.notices(user);
  }

  @Post("notices/:id/read")
  @Header("Cache-Control", "no-store")
  markNoticeRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.demands.markNoticeRead(user, id);
  }

  @Post(":id/stop-auto-check")
  stopAutoCheck(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.demands.stopAutoCheck(user, id);
  }

  @Post(":id/remove")
  @Header("Cache-Control", "no-store")
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.demands.remove(user, id);
  }

  @Post(":id/check")
  check(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.demands.check(user, id);
  }
}
