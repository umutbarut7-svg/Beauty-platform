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
import { MvpService } from "./mvp.service.js";
import {
  ResultDto,
  StaffRatingDto,
  SatisfactionDto,
  OwnCancellationDto,
} from "./mvp.dto.js";
@Controller("mvp/v1")
export class MvpController {
  constructor(private readonly service: MvpService) {}
  @Get("capabilities") capabilities() {
    return this.service.capabilities();
  }
  @Get("customer/assistant-businesses")
  @Header("Cache-Control", "no-store")
  ownAssistantBusinesses(@CurrentUser() user: AuthenticatedUser) {
    return this.service.ownAssistantBusinesses(user);
  }
  @Post(
    "customer/businesses/:businessId/appointments/:appointmentId/staff-rating",
  )
  @Header("Cache-Control", "no-store")
  rateStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() input: StaffRatingDto,
  ) {
    return this.service.rateStaff(user, businessId, appointmentId, input);
  }
  @Header("Cache-Control", "no-store")
  @Get("customer/bookings")
  ownBookings(
    @CurrentUser() user: AuthenticatedUser,
    @Query("after") after?: string,
  ) {
    return this.service.ownBookings(user, after);
  }
  @Get("customer/businesses/:businessId/appointments/:appointmentId/result")
  @Header("Cache-Control", "no-store")
  ownResult(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.service.ownResult(user, businessId, appointmentId);
  }
  @Post("customer/businesses/:businessId/appointments/:appointmentId/cancel")
  ownCancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: OwnCancellationDto,
  ) {
    return this.service.ownCancel(user, businessId, appointmentId, dto);
  }
  @Get("bookings") bookings(@CurrentUser() user: AuthenticatedUser) {
    return this.service.bookings(user);
  }
  @Get("passport")
  @Header("Cache-Control", "no-store")
  passport(
    @CurrentUser() user: AuthenticatedUser,
    @Query("after") after?: string,
  ) {
    return this.service.passport(user, after);
  }
  @Get("catalog/:businessId") catalog(
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.catalog(businessId);
  }
  @Get("businesses/:businessId/appointments/:appointmentId/result")
  @Header("Cache-Control", "no-store")
  result(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.service.getResult(user, businessId, appointmentId);
  }
  @Post("businesses/:businessId/appointments/:appointmentId/result") record(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: ResultDto,
  ) {
    return this.service.recordResult(user, businessId, appointmentId, dto);
  }
  @Post("businesses/:businessId/appointments/:appointmentId/satisfaction")
  satisfy(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: SatisfactionDto,
  ) {
    return this.service.satisfy(user, businessId, appointmentId, dto);
  }
}
