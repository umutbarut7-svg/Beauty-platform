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
import {
  RecoveryReviewService,
  type ReviewReason,
} from "./recovery-review.service.js";
class CancelPreparedDto {
  @IsIn(["OPERATOR_UNAVAILABLE", "DUPLICATE_PREPARATION", "ENTRY_CORRECTION"])
  reason!: ReviewReason;
}
class ResolveRecordedDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,128}$/) resultId!: string;
}
@Controller("businesses/:businessId/financial/recovery-review")
export class RecoveryReviewController {
  constructor(private readonly service: RecoveryReviewService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  queue(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("after") after?: string,
  ) {
    return this.service.queue(user, businessId, after);
  }
  @Get(":operationId/evidence")
  @Header("Cache-Control", "no-store")
  inspect(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("operationId", ResourceIdPipe) operationId: string,
  ) {
    return this.service.inspect(user, businessId, operationId);
  }
  @Post(":operationId/resolve-recorded")
  @Header("Cache-Control", "no-store")
  resolve(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("operationId", ResourceIdPipe) operationId: string,
    @Body() input: ResolveRecordedDto,
  ) {
    return this.service.resolveRecorded(
      user,
      businessId,
      operationId,
      input.resultId,
    );
  }
  @Post(":operationId/cancel-prepared")
  @Header("Cache-Control", "no-store")
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("operationId", ResourceIdPipe) operationId: string,
    @Body() input: CancelPreparedDto,
  ) {
    return this.service.cancelPrepared(
      user,
      businessId,
      operationId,
      input.reason,
    );
  }
}
