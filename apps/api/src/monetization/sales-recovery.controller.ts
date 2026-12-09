/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { IsObject, IsString, Matches } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { SalesRecoveryService } from "./sales-recovery.service.js";
class PrepareSalesRecoveryDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,128}$/) requestId!: string;
  @IsObject() command!: Record<string, unknown>;
}
@Controller("businesses/:businessId/financial/sales-recovery")
export class SalesRecoveryController {
  constructor(private readonly service: SalesRecoveryService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  pending(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.pending(user, businessId);
  }
  @Post()
  @Header("Cache-Control", "no-store")
  prepare(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: PrepareSalesRecoveryDto,
  ) {
    return this.service.prepare(user, businessId, dto.requestId, dto.command);
  }
  @Post(":operationId/execute")
  @Header("Cache-Control", "no-store")
  execute(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("operationId", ResourceIdPipe) operationId: string,
  ) {
    return this.service.execute(user, businessId, operationId);
  }
  @Post(":operationId/cancel")
  @Header("Cache-Control", "no-store")
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("operationId", ResourceIdPipe) operationId: string,
  ) {
    return this.service.cancelPrepared(user, businessId, operationId);
  }
}
