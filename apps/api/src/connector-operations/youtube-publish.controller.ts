/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  Equals,
  IsOptional,
  IsIn,
  ValidateIf,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { providerConnections } from "@beauty-platform/types";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { YOUTUBE_CHANNEL_ID } from "./youtube.service.js";
import {
  YOUTUBE_ASSET_SHA256,
  type YouTubePublishInput,
  YouTubePublishService,
} from "./youtube-publish.service.js";

class ApprovedYouTubeDraft implements YouTubePublishInput {
  @IsString() @Matches(YOUTUBE_CHANNEL_ID) channelId!: string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) serviceId!: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  professionalId?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  campaignReference?: string;
  @IsString() @MaxLength(2048) videoUrl!: string;
  @IsString() @Matches(YOUTUBE_ASSET_SHA256) assetSha256!: string;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
  @IsString() @MinLength(1) @MaxLength(100) title!: string;
  @IsString() @MinLength(1) @MaxLength(1500) summary!: string;
  @Equals(true) approved!: true;
  @ValidateIf((_body, value) => value !== undefined)
  @IsIn(providerConnections.youtubePrivacyValues)
  privacy?: providerConnections.YoutubePrivacy;
}

@Controller("businesses/:businessId/connectors/youtube")
export class YouTubePublishController {
  constructor(private readonly youtube: YouTubePublishService) {}

  @Get("draft")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  draft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.youtube.draft(user, businessId);
  }

  @Post("publish")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: ApprovedYouTubeDraft,
  ) {
    return this.youtube.publish(user, businessId, body);
  }
  @Get("uploads/:key")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  uploadStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("key") key: string,
  ) {
    return this.youtube.uploadStatus(user, businessId, key);
  }
}
