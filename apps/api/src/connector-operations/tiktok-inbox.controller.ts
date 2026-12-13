/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Equals, IsString, Matches, MaxLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  TikTokInboxService,
  type TikTokInboxInput,
} from "./tiktok-inbox.service.js";

class ApprovedTikTokInboxDraft implements TikTokInboxInput {
  @IsString() @MaxLength(2048) videoUrl!: string;
  @Equals(true) approved!: true;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
}

@Controller("businesses/:businessId/connectors/tiktok/inbox")
export class TikTokInboxController {
  constructor(private readonly inbox: TikTokInboxService) {}

  @Get("draft")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  draft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.inbox.draft(user, businessId);
  }

  @Post("upload")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: ApprovedTikTokInboxDraft,
  ) {
    return this.inbox.upload(user, businessId, body);
  }
}
