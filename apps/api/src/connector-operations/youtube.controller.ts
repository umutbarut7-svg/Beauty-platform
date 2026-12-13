/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { YouTubeService } from "./youtube.service.js";

class YouTubePageQuery {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(1024) pageToken?: string;
}

@Controller("businesses/:businessId/connectors/youtube/channels")
export class YouTubeController {
  constructor(private readonly youtube: YouTubeService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  channels(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: YouTubePageQuery,
  ) {
    return this.youtube.channels(user, businessId, query.pageToken);
  }

  @Get(":channelId/videos")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  videos(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("channelId") channelId: string,
    @Query() query: YouTubePageQuery,
  ) {
    return this.youtube.videos(user, businessId, channelId, query.pageToken);
  }
}
