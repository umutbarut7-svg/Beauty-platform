/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { GooglePlacesService } from "./google-places.service.js";

@Controller("businesses/:businessId/connectors/google-places")
export class GooglePlacesController {
  constructor(private readonly places: GooglePlacesService) {}

  @Get("place")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  place(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.places.place(user, businessId);
  }
}
