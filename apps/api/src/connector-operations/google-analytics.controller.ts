/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { GoogleAnalyticsService } from "./google-analytics.service.js";

@Controller("businesses/:businessId/connectors/google-analytics/report")
export class GoogleAnalyticsController {
  constructor(private readonly analytics: GoogleAnalyticsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  report(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.analytics.report(user, businessId);
  }
}
