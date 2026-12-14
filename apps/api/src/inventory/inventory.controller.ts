/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { InventoryService } from "./inventory.service.js";
import {
  AppointmentConsumptionDto,
  ImportProductsDto,
  ProductPageDto,
  StockMovementDto,
  UpdateProductDto,
} from "./inventory.dto.js";
@Controller("businesses/:businessId/products")
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}
  @Get() list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() page: ProductPageDto,
  ) {
    return this.inventory.list(user, businessId, page.after);
  }
  @Post("import") importProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ImportProductsDto,
  ) {
    return this.inventory.importProducts(user, businessId, dto);
  }
  @Post("import/confirmed") importConfirmedProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ImportProductsDto,
  ) {
    return this.inventory.importProducts(user, businessId, dto, true);
  }
  @Patch(":productId") update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.inventory.update(user, businessId, productId, dto);
  }
  @Post(":productId/movements") move(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
    @Body() dto: StockMovementDto,
  ) {
    return this.inventory.move(user, businessId, productId, dto);
  }
  @Get(":productId/movements/page") historyPage(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
    @Query() dto: ProductPageDto,
  ) {
    return this.inventory.historyPage(user, businessId, productId, dto.after);
  }

  @Get(":productId/movements") history(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
  ) {
    return this.inventory.history(user, businessId, productId);
  }
}
@Controller("mvp/v1/catalog/:businessId/products")
export class PublicProductsController {
  constructor(private readonly inventory: InventoryService) {}
  @Get() list(
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() page: ProductPageDto,
  ) {
    return this.inventory.publicCatalog(businessId, page.after);
  }
}

@Controller("businesses/:businessId/appointments/:appointmentId/materials")
export class AppointmentMaterialsController {
  constructor(private readonly inventory: InventoryService) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.inventory.consumption(user, businessId, appointmentId);
  }
  @Post()
  @Header("Cache-Control", "private, no-store")
  consume(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: AppointmentConsumptionDto,
  ) {
    return this.inventory.consume(user, businessId, appointmentId, dto);
  }
}
