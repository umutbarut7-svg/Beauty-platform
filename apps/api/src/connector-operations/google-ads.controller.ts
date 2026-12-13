/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { GoogleAdsService } from "./google-ads.service.js";

@Controller("businesses/:businessId/connectors/google-ads")
export class GoogleAdsController {
  constructor(private readonly service: GoogleAdsService) {}

  @Get("accounts")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  accounts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.accounts(user, businessId);
  }
}
