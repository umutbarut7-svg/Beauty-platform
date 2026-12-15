/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { IsDateString, IsString, Matches } from "class-validator";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  CampaignReferenceService,
  campaignLinksEnabled,
} from "./campaign-reference.service.js";
class IssueDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) campaignId!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) serviceId!: string;
  @IsDateString({ strict: true }) expiresAt!: string;
}
class RevokeDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) token!: string;
}
@Controller("businesses/:businessId/growth/campaign-links")
export class CampaignLinksController {
  constructor(private readonly service: CampaignReferenceService) {}
  @Get("options") options(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.service.options(user, b);
  }
  @Get("summary")
  @Header("Cache-Control", "private, no-store")
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.service.summary(user, b);
  }
  @Post("issue") @Throttle({ default: { limit: 10, ttl: 60000 } }) async issue(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: IssueDto,
  ) {
    campaignLinksEnabled();
    const result = await this.service.issue(
      user,
      b,
      dto.campaignId,
      dto.serviceId,
      new Date(dto.expiresAt),
    );
    return {
      businessId: b,
      campaignId: dto.campaignId,
      serviceId: dto.serviceId,
      ...result,
    };
  }
  @Post("revoke") revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: RevokeDto,
  ) {
    return this.service.revoke(user, b, dto.token);
  }
  @Post("appointments/:appointmentId/withdraw") withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("appointmentId", ResourceIdPipe) a: string,
  ) {
    return this.service.withdraw(user, b, a);
  }
}
