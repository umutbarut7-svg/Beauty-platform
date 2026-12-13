/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { IsInt, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { StaffPerformanceService } from "./staff-performance.service.js";

class StaffCommissionRateDto {
  @IsInt() @Min(0) @Max(10000) basisPoints!: number;
  @IsString() @MaxLength(500) reason!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,128}$/) requestId!: string;
}

@Controller("businesses/:businessId/financial/staff-performance")
export class StaffPerformanceController {
  constructor(private readonly service: StaffPerformanceService) {}

  @Get()
  report(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("month") month?: string,
  ) {
    return this.service.report(user, businessId, month);
  }

  @Post(":staffId/commission-rate")
  recordRate(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("staffId", ResourceIdPipe) staffId: string,
    @Body() input: StaffCommissionRateDto,
  ) {
    return this.service.recordRate(user, businessId, staffId, input);
  }
}
