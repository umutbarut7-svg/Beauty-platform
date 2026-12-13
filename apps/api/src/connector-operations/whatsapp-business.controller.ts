/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Equals, IsString, Matches } from "class-validator";
import { CurrentUser, Public } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";
import {
  verifyWhatsappChallenge,
  verifyWhatsappWebhooks,
  whatsappWebhookConfig,
} from "./whatsapp-webhook.js";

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

  @Get("booking-reminder/:appointmentId/delivery")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  reminderDelivery(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.whatsapp.reminderDelivery(user, businessId, appointmentId);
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

@Controller("connector-webhooks/whatsapp")
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class WhatsAppWebhookController {
  constructor(private readonly whatsapp: WhatsAppBusinessService) {}

  @Public()
  @Get()
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/plain; charset=utf-8")
  verify(
    @Query("hub.mode") mode: unknown,
    @Query("hub.verify_token") token: unknown,
    @Query("hub.challenge") challenge: unknown,
  ) {
    return verifyWhatsappChallenge(
      whatsappWebhookConfig(),
      mode,
      token,
      challenge,
    );
  }

  @Public()
  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async receive(
    @Headers("x-hub-signature-256") signature: unknown,
    @Req() request: { rawBody?: Buffer },
  ) {
    const config = whatsappWebhookConfig();
    const statuses = verifyWhatsappWebhooks(config, request.rawBody, signature);
    for (const status of statuses)
      await this.whatsapp.recordDelivery(config.businessId, status);
    return { received: true };
  }
}
