/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  LiquidityQueryDto,
  RecalculateLiquidityDto,
} from "./marketplace-liquidity.dto.js";
import { MarketplaceLiquidityService } from "./marketplace-liquidity.service.js";
@Controller("businesses/:businessId/marketplace")
export class MarketplaceLiquidityController {
  constructor(private readonly service: MarketplaceLiquidityService) {}
  @Get("demand/dashboard")
  @Header("Cache-Control", "no-store")
  async demandDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    const [overview, signals] = await Promise.all([
      this.service.overview(user, businessId, query.window),
      this.service.demand(user, businessId, 20, query.window),
    ]);
    const snapshot = overview.snapshot;
    return {
      businessId,
      window: query.window,
      status: overview.status,
      snapshot: snapshot
        ? {
            periodStart: snapshot.periodStart,
            periodEnd: snapshot.periodEnd,
            observedAt: snapshot.observedAt,
            window: snapshot.window,
          }
        : null,
      signals: signals.map(
        (s: {
          id: string;
          sourceEntityType: string;
          reviewedAt: Date | null;
          signalType: string;
          source: string;
          timeWindow: string;
          value: unknown;
          observedAt: Date;
          dataState: string;
        }) => ({
          id: s.id,
          signalType: s.signalType,
          source: s.source,
          timeWindow: s.timeWindow,
          value: String(s.value),
          observedAt: s.observedAt,
          dataState: s.dataState,
          review:
            s.sourceEntityType === "CUSTOMER_RESULT_DEMAND" &&
            s.signalType === "UNFULFILLED_DEMAND" &&
            s.source === "OBSERVED"
              ? s.reviewedAt
                ? "REVIEWED"
                : "PENDING"
              : null,
        }),
      ),
    };
  }
  @Get("liquidity") liquidity(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    return this.service.overview(user, businessId, query.window);
  }
  @Get("demand") demand(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    return this.service.demand(user, businessId, query.limit, query.window);
  }
  @Post("demand/:signalId/review")
  @Header("Cache-Control", "no-store")
  reviewResultDemand(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("signalId", ResourceIdPipe) signalId: string,
  ) {
    return this.service.reviewResultDemand(user, businessId, signalId);
  }
  @Get("supply") supply(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    return this.service.supply(user, businessId, query.limit);
  }
  @Get("capacity") capacity(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    return this.service.capacity(user, businessId, query.limit);
  }
  @Get("supply-gaps") gaps(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    return this.service.gaps(user, businessId, query.limit);
  }
  @Get("opportunities") opportunities(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LiquidityQueryDto,
  ) {
    return this.service.opportunities(user, businessId, query.limit);
  }
  @Post("recalculate") recalculate(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: RecalculateLiquidityDto,
  ) {
    return this.service.recalculate(user, businessId, dto.window);
  }
}
