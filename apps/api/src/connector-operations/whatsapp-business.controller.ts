/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Body, Controller, Get, Header, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Equals, IsString, Matches } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";

class BookingReminderBody {
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  appointmentId!: string;

  @Equals(true)
  approved!: true;
}

@Controller("businesses/:businessId/connectors/whatsapp")
export class WhatsAppBusinessController {
  constructor(private readonly whatsapp: WhatsAppBusinessService) {}

  @Get("account")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  account(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.whatsapp.account(user, businessId);
  }

  @Post("booking-reminder")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  sendBookingReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() input: BookingReminderBody,
  ) {
    return this.whatsapp.sendBookingReminder(
      user,
      businessId,
      input.appointmentId,
      input.approved,
    );
  }
}
