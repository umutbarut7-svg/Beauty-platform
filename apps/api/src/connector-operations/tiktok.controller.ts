/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { TikTokService } from "./tiktok.service.js";

class TikTokPageQuery {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(16) pageToken?: string;
}

@Controller("businesses/:businessId/connectors/tiktok")
export class TikTokController {
  constructor(private readonly tiktok: TikTokService) {}

  @Get("profile")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  profile(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.tiktok.profile(user, businessId);
  }

  @Get("videos")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  videos(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: TikTokPageQuery,
  ) {
    return this.tiktok.videos(user, businessId, query.pageToken);
  }
}
