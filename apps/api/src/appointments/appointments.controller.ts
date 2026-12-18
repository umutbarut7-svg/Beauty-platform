/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  AvailabilityQueryDto,
  BusinessAppointmentDayDto,
  RescheduleDayDto,
  ConfirmedRescheduleDto,
  ScheduleRevisionDto,
  ConfirmedStaffHoursDto,
  ConfirmedStaffHoursImportDto,
  ConfirmedStaffTimeOffDto,
  ManagerBookingSearchDto,
  ManagerBookingSlotsDto,
  ManagerBookingCreateDto,
  CancelAppointmentDto,
  CreateAppointmentDto,
  CreateStaffTimeOffDto,
  ReplaceStaffWorkingHoursDto,
  UpdateAppointmentDto,
  UpdateAppointmentStatusDto,
  UpdateStaffTimeOffDto,
} from "./appointment.dto.js";
import { AppointmentsService } from "./appointments.service.js";

@Controller("businesses/:businessId")
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}
  @Get("availability") availability(
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: AvailabilityQueryDto,
  ) {
    const options: [string[]?, string?] = [];
    if (query.extra) options[0] = query.extra.split(",");
    if (query.serviceQuantities) options[1] = query.serviceQuantities;
    return this.appointments.availabilityFor(
      businessId,
      query.serviceId,
      query.staffMemberId,
      query.date,
      query.locationId,
      ...options,
    );
  }
  @Get("appointments") list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.appointments.list(user, businessId);
  }
  @Get("appointments/day") day(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: BusinessAppointmentDayDto,
  ) {
    return this.appointments.businessDay(
      user,
      businessId,
      query.day,
      query.after,
    );
  }
  @Get("staff-schedule/options") scheduleOptions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.appointments.scheduleOptions(user, businessId);
  }
  @Post("staff-schedule/import/confirm")
  confirmStaffHoursImport(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ConfirmedStaffHoursImportDto,
  ) {
    return this.appointments.confirmedHoursImport(user, businessId, dto);
  }
  @Get("appointments/manager-customers") managerCustomers(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ManagerBookingSearchDto,
  ) {
    return this.appointments.managerCustomers(
      user,
      businessId,
      query.search,
      query.customerId,
    );
  }
  @Get("appointments/manager-options") managerOptions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.appointments.managerOptions(user, businessId);
  }
  @Get("appointments/manager-slots") managerSlots(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ManagerBookingSlotsDto,
  ) {
    return this.appointments.managerSlots(user, businessId, query);
  }
  @Post("appointments/manager-confirmed") managerCreate(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ManagerBookingCreateDto,
  ) {
    return this.appointments.managerCreate(user, businessId, dto);
  }
  @Get("appointments/:appointmentId") get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.appointments.get(user, businessId, appointmentId);
  }
  @Post("appointments") create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: CreateAppointmentDto,
  ) {
    return this.appointments.create(user, businessId, dto);
  }
  @Patch("appointments/:appointmentId") update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: UpdateAppointmentDto,
  ) {
    return this.appointments.update(user, businessId, appointmentId, dto);
  }
  @Get("appointments/:appointmentId/reschedule-slots") rescheduleSlots(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Query() query: RescheduleDayDto,
  ) {
    return this.appointments.rescheduleSlots(
      user,
      businessId,
      appointmentId,
      query.day,
    );
  }
  @Patch("appointments/:appointmentId/reschedule/confirmed")
  rescheduleConfirmed(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: ConfirmedRescheduleDto,
  ) {
    return this.appointments.rescheduleConfirmed(
      user,
      businessId,
      appointmentId,
      dto,
    );
  }
  @Post("appointments/:appointmentId/cancel") cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: CancelAppointmentDto,
  ) {
    return this.appointments.cancel(user, businessId, appointmentId, dto);
  }
  @Patch("appointments/:appointmentId/status") status(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: UpdateAppointmentStatusDto,
  ) {
    return this.appointments.changeStatus(
      user,
      businessId,
      appointmentId,
      dto.status,
      dto.reason,
      dto.expectedStatus,
      dto.expectedUpdatedAt,
    );
  }
  @Get("appointments/:appointmentId/status-history") history(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.appointments.statusHistory(user, businessId, appointmentId);
  }
}

@Controller("businesses/:businessId/staff/:memberId")
export class StaffAvailabilityController {
  constructor(private readonly appointments: AppointmentsService) {}
  @Get("schedule/confirmed") scheduleSnapshot(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) staffId: string,
  ) {
    return this.appointments.confirmedSchedule(user, businessId, staffId);
  }
  @Put("schedule/confirmed/hours") confirmedHours(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) staffId: string,
    @Body() dto: ConfirmedStaffHoursDto,
  ) {
    return this.appointments.confirmedHours(user, businessId, staffId, dto);
  }
  @Post("schedule/confirmed/time-off") confirmedTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) staffId: string,
    @Body() dto: ConfirmedStaffTimeOffDto,
  ) {
    return this.appointments.confirmedTimeOff(user, businessId, staffId, dto);
  }
  @Patch("schedule/confirmed/time-off/:timeOffId") confirmedEditTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) staffId: string,
    @Param("timeOffId", ResourceIdPipe) id: string,
    @Body() dto: ConfirmedStaffTimeOffDto,
  ) {
    return this.appointments.confirmedTimeOff(
      user,
      businessId,
      staffId,
      dto,
      id,
    );
  }
  @Post("schedule/confirmed/time-off/:timeOffId/remove") confirmedRemoveTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) staffId: string,
    @Param("timeOffId", ResourceIdPipe) id: string,
    @Body() dto: ScheduleRevisionDto,
  ) {
    return this.appointments.confirmedRemoveTimeOff(
      user,
      businessId,
      staffId,
      id,
      dto.expectedRevision,
    );
  }
  @Get("working-hours") hours(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) memberId: string,
  ) {
    return this.appointments.getStaffHours(user, businessId, memberId);
  }
  @Put("working-hours") replaceHours(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) memberId: string,
    @Body() dto: ReplaceStaffWorkingHoursDto,
  ) {
    return this.appointments.replaceStaffHours(user, businessId, memberId, dto);
  }
  @Get("time-off") timeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) memberId: string,
  ) {
    return this.appointments.listTimeOff(user, businessId, memberId);
  }
  @Post("time-off") addTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) memberId: string,
    @Body() dto: CreateStaffTimeOffDto,
  ) {
    return this.appointments.addTimeOff(user, businessId, memberId, dto);
  }
  @Delete("time-off/:timeOffId") @HttpCode(204) deleteTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) memberId: string,
    @Param("timeOffId", ResourceIdPipe) timeOffId: string,
  ) {
    return this.appointments.deleteTimeOff(
      user,
      businessId,
      memberId,
      timeOffId,
    );
  }
  @Patch("time-off/:timeOffId") updateTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("memberId", ResourceIdPipe) memberId: string,
    @Param("timeOffId", ResourceIdPipe) timeOffId: string,
    @Body() dto: UpdateStaffTimeOffDto,
  ) {
    return this.appointments.updateTimeOff(
      user,
      businessId,
      memberId,
      timeOffId,
      dto,
    );
  }
}
