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
import { IsIn, IsString, Matches } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { TenderLinkService } from "./tender-link.service.js";
class LinkDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @IsIn(["POS", "BANK_TRANSFER"]) method!: "POS" | "BANK_TRANSFER";
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,128}$/) requestId!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,128}$/) ledgerEntryId!: string;
  @IsString() @Matches(/^[A-Z0-9_-]{3,64}$/) sourceAlias!: string;
  @IsString() @Matches(/^[A-Z0-9_-]{3,64}$/) reference!: string;
  @IsIn(["CHARGE", "REFUND"]) type!: "CHARGE" | "REFUND";
  @IsString() @Matches(/^[1-9]\d{0,17}$/) amountMinor!: string;
}
@Controller("businesses/:businessId/financial/tender-links")
export class TenderLinkController {
  constructor(private readonly service: TenderLinkService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("day") day: string,
    @Query("method") method: "POS" | "BANK_TRANSFER",
    @Query("after") after?: string,
  ) {
    return this.service.list(user, businessId, { day, method }, after);
  }
  @Post()
  @Header("Cache-Control", "no-store")
  link(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() input: LinkDto,
  ) {
    return this.service.link(user, businessId, input);
  }
  @Post(":linkId/revoke")
  @Header("Cache-Control", "no-store")
  revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("linkId", ResourceIdPipe) linkId: string,
  ) {
    return this.service.revoke(user, businessId, linkId);
  }
}
