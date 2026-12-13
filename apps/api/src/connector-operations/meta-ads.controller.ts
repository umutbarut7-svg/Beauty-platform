/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { MetaAdsService } from "./meta-ads.service.js";

class AccountsQuery {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(512) cursor?: string;
}

@Controller("businesses/:businessId/connectors/meta/ad-accounts")
@Throttle({ default: { limit: 6, ttl: 60_000 } })
export class MetaAdsController {
  constructor(private readonly ads: MetaAdsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  accounts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: AccountsQuery,
  ) {
    return this.ads.accounts(user, businessId, query.cursor);
  }

  @Get(":accountId/insights")
  @Header("Cache-Control", "no-store")
  insights(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("accountId", ResourceIdPipe) accountId: string,
  ) {
    return this.ads.insights(user, businessId, accountId);
  }
}
