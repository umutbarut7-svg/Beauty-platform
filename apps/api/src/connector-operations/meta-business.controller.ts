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
import { Throttle } from "@nestjs/throttler";
import {
  Equals,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  META_ID,
  MetaBusinessOperations,
  type MetaPublishInput,
  type InstagramPublishInput,
  type InstagramReelInput,
} from "./meta-business.service.js";

class PagesQuery {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(512) cursor?: string;
}

class MetaPublishBody implements MetaPublishInput {
  @IsString() @Matches(META_ID) pageId!: string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) serviceId!: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  professionalId?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  campaignReference?: string;
  @IsString() @MinLength(1) @MaxLength(1500) summary!: string;
  @Equals(true) approved!: true;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
}

class InstagramPublishBody
  extends MetaPublishBody
  implements InstagramPublishInput
{
  @IsString() @Matches(META_ID) instagramId!: string;
  @IsString() @MaxLength(2048) imageUrl!: string;
}

class InstagramReelBody extends MetaPublishBody implements InstagramReelInput {
  @IsString() @Matches(META_ID) instagramId!: string;
  @IsString() @MaxLength(2048) videoUrl!: string;
}

@Controller("businesses/:businessId/connectors/meta")
export class MetaBusinessController {
  constructor(private readonly meta: MetaBusinessOperations) {}

  @Get("pages")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  pages(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: PagesQuery,
  ) {
    return this.meta.pages(user, businessId, query.cursor);
  }

  @Get("instagram/draft")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  instagramDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.meta.instagramDraft(user, businessId);
  }

  @Post("instagram/publish")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  publishInstagram(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: InstagramPublishBody,
  ) {
    return this.meta.publishInstagram(user, businessId, body);
  }

  @Get("instagram/reels/draft")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  instagramReelDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.meta.instagramReelDraft(user, businessId);
  }

  @Post("instagram/reels/publish")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  publishInstagramReel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: InstagramReelBody,
  ) {
    return this.meta.publishInstagramReel(user, businessId, body);
  }

  @Post("publish")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: MetaPublishBody,
  ) {
    return this.meta.publish(user, businessId, body);
  }
}
