/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { GoogleCalendarService } from "./google-calendar.service.js";

class CalendarPageQuery {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(1024) pageToken?: string;
}

@Controller("businesses/:businessId/connectors/google-calendar/calendars")
export class GoogleCalendarController {
  constructor(private readonly calendar: GoogleCalendarService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  calendars(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: CalendarPageQuery,
  ) {
    return this.calendar.calendars(user, businessId, query.pageToken);
  }
}
