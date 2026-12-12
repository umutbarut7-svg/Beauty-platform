/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Controller, Get, Header, Param } from "@nestjs/common";
import { businessConnections } from "@beauty-platform/types";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { BusinessesService } from "./businesses.service.js";
import { ResourceIdPipe } from "./resource-id.pipe.js";

@Controller("businesses/:businessId/connection-capabilities")
export class BusinessConnectionsController {
  constructor(private readonly businesses: BusinessesService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    await this.businesses.getBusiness(user, businessId);
    return businessConnections.businessConnectionRegistry(businessId);
  }
}
