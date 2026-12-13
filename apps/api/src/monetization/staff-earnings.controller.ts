/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { IsIn, IsString, Matches, MaxLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { StaffEarningsService } from "./staff-earnings.service.js";

class BonusDto {
  @IsString() @Matches(/^[1-9]\d{0,17}$/) amountMinor!: string;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsString() @MaxLength(500) reason!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,128}$/) requestId!: string;
}
class PaymentDto {
  @IsIn(["CASH", "BANK_TRANSFER"]) method!: "CASH" | "BANK_TRANSFER";
  @IsString() @MaxLength(128) reference!: string;
}

@Controller(
  "businesses/:businessId/financial/staff-performance/:staffId/earnings",
)
export class StaffEarningsController {
  constructor(private readonly service: StaffEarningsService) {}
  @Get()
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("staffId", ResourceIdPipe) staffId: string,
    @Query("after") after?: string,
  ) {
    return this.service.history(user, businessId, staffId, after);
  }
  @Post("commission/:appointmentId")
  commission(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("staffId", ResourceIdPipe) staffId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.service.commission(user, businessId, staffId, appointmentId);
  }
  @Post("bonus")
  bonus(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("staffId", ResourceIdPipe) staffId: string,
    @Body() input: BonusDto,
  ) {
    return this.service.bonus(user, businessId, staffId, input);
  }
  @Post(":earningId/payment")
  payment(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("staffId", ResourceIdPipe) staffId: string,
    @Param("earningId", ResourceIdPipe) earningId: string,
    @Body() input: PaymentDto,
  ) {
    return this.service.payment(user, businessId, staffId, earningId, input);
  }
}
