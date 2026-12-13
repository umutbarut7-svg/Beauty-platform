/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";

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
}
