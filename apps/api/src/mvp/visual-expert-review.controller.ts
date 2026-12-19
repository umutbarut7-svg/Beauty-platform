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
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { VisualExpertReviewService } from "./visual-expert-review.service.js";
import {
  AppendExpertReviewDto,
  MineExpertReviewDto,
  ShareExpertReviewDto,
} from "./visual-expert-review.dto.js";

@Controller("mvp/v1/expert-reviews")
export class VisualExpertReviewController {
  constructor(private readonly reviews: VisualExpertReviewService) {}
  @Header("Cache-Control", "private, no-store")
  @Get("mine")
  mine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: MineExpertReviewDto,
  ) {
    return this.reviews.mine(user, query);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("mine/:shareId/withdraw")
  withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @Param("shareId", ResourceIdPipe) shareId: string,
  ) {
    return this.reviews.withdraw(user, shareId);
  }
  @Header("Cache-Control", "private, no-store")
  @Get("appointments/:businessId/:appointmentId/share-options")
  options(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.reviews.options(user, businessId, appointmentId);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("appointments/:businessId/:appointmentId/share")
  share(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: ShareExpertReviewDto,
  ) {
    return this.reviews.share(user, businessId, appointmentId, dto);
  }
  @Header("Cache-Control", "private, no-store")
  @Get("appointments/:businessId/:appointmentId")
  assigned(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.reviews.assigned(user, businessId, appointmentId);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("appointments/:businessId/:appointmentId/:shareId")
  append(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Param("shareId", ResourceIdPipe) shareId: string,
    @Body() dto: AppendExpertReviewDto,
  ) {
    return this.reviews.append(user, businessId, appointmentId, shareId, dto);
  }
}
