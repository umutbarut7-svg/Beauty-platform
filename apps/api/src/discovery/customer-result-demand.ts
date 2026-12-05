/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Equals, IsString, Matches, MaxLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { DiscoveryService } from "./discovery.service.js";
import { normalizeSearchText } from "./search-normalization.js";

class CreateResultDemandDto {
  @IsString() @MaxLength(120) service!: string;
  @IsString() @Matches(/^[A-Z][A-Z0-9_]{1,63}$/) resultSkill!: string;
  @IsString() @MaxLength(100) city!: string;
  @Equals(true) consent!: true;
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
    if (input.consent !== true || !service || !city)
      throw new BadRequestException("Service, city and consent are required");

    const scope = {
      ownerId: user.id,
      service,
      resultSkill: input.resultSkill,
      city,
    };
    await this.db.customerResultDemand.createMany({
      data: scope,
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
      select: { id: true, service: true, resultSkill: true, city: true },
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
      ...request,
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
    const result = await this.discovery.match({
      source: "TEXT",
      service: request.service,
      city: request.city,
      verifiedResultSkill: request.resultSkill,
      limit: 10,
    });
    const eligible = result.items.filter(
      (item) => item.professionals.length && item.services.length,
    );
    if (result.meta.noMatch || !eligible.length)
      return { id, status: "PENDING" as const, items: [] };
    // The business demand panel receives no owner information or customer text.
    await this.db.marketplaceDemandSignal.createMany({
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
    });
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
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.demands.list(user);
  }

  @Post(":id/check")
  check(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.demands.check(user, id);
  }
}
