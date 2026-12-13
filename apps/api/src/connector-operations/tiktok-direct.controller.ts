/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  Equals,
  IsBoolean,
  IsIn,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { tiktokDirect } from "@beauty-platform/types";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  TikTokDirectService,
  type TikTokDirectInput,
} from "./tiktok-direct.service.js";

class DirectPostBody implements TikTokDirectInput {
  @IsString() @Matches(/^[a-f0-9]{64}$/) reviewId!: string;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
  @IsString() @MaxLength(2200) title!: string;
  @IsIn(tiktokDirect.privacyLevels) privacy!: tiktokDirect.Privacy;
  @IsBoolean() allowComment!: boolean;
  @IsBoolean() allowDuet!: boolean;
  @IsBoolean() allowStitch!: boolean;
  @IsBoolean() commercial!: boolean;
  @IsBoolean() ownBrand!: boolean;
  @IsBoolean() brandedContent!: boolean;
  @IsBoolean() aiGenerated!: boolean;
  @Equals(true) acceptedDeclaration!: boolean;
  @Equals(true) approved!: boolean;
}

@Controller("businesses/:businessId/connectors/tiktok-direct")
export class TikTokDirectController {
  constructor(private readonly direct: TikTokDirectService) {}

  @Get("draft")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  draft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.direct.draft(user, businessId);
  }

  @Post("publish")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: DirectPostBody,
  ) {
    return this.direct.publish(user, businessId, body);
  }

  @Get("status/:key")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("key") key: string,
  ) {
    return this.direct.status(user, businessId, key);
  }
}
