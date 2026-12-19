/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { InventoryService } from "./inventory.service.js";
import {
  AppointmentConsumptionDto,
  ContributionPageDto,
  ImportProductsDto,
  ProductPageDto,
  ProductLookupDto,
  MaterialProductPageDto,
  MaterialRecipeDto,
  MaterialCorrectionPreviewDto,
  ConfirmMaterialCorrectionDto,
  PublicProductPageDto,
  PublicSelectionDto,
  ProductCostDto,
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
    return this.inventory.list(
      user,
      businessId,
      page.after,
      page.lowStock === "true",
    );
  }
  @Get("lookup")
  @Header("Cache-Control", "private, no-store")
  lookup(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ProductLookupDto,
  ) {
    return this.inventory.lookupBySku(user, businessId, query.sku);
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
  // The complete command is needed to match its digest. Keep private
  // quantities, prices and descriptions out of query strings.
  @Post("import/confirmed/receipt")
  @Header("Cache-Control", "private, no-store")
  importReceipt(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: ImportProductsDto,
  ) {
    return this.inventory.importProducts(user, businessId, dto, true, true);
  }
  @Post(":productId/movements/receipt")
  @Header("Cache-Control", "private, no-store")
  movementReceipt(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
    @Body() dto: StockMovementDto,
  ) {
    return this.inventory.move(user, businessId, productId, dto, true);
  }
  @Get("receipts/mine")
  @Header("Cache-Control", "private, no-store")
  myReceipts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() page: ProductPageDto,
  ) {
    return this.inventory.myReceipts(user, businessId, page.after);
  }
  @Get("movements/recent")
  @Header("Cache-Control", "private, no-store")
  recentMovements(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.inventory.recentMovements(user, businessId);
  }
  @Get("service-contribution")
  @Header("Cache-Control", "private, no-store")
  serviceContribution(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ContributionPageDto,
  ) {
    return this.inventory.serviceContribution(
      user,
      businessId,
      query.after,
      query.days,
    );
  }
  @Get("service-material-recipes/:serviceId")
  @Header("Cache-Control", "private, no-store")
  recipe(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("serviceId", ResourceIdPipe) serviceId: string,
  ) {
    return this.inventory.materialRecipe(user, businessId, serviceId);
  }
  @Put("service-material-recipes/:serviceId")
  @Header("Cache-Control", "private, no-store")
  saveRecipe(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("serviceId", ResourceIdPipe) serviceId: string,
    @Body() dto: MaterialRecipeDto,
  ) {
    return this.inventory.setMaterialRecipe(user, businessId, serviceId, dto);
  }
  @Get(":productId/cost")
  @Header("Cache-Control", "private, no-store")
  productCost(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
  ) {
    return this.inventory.productCost(user, businessId, productId);
  }
  @Patch(":productId/cost")
  @Header("Cache-Control", "private, no-store")
  setProductCost(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("productId", ResourceIdPipe) productId: string,
    @Body() dto: ProductCostDto,
  ) {
    return this.inventory.setProductCost(user, businessId, productId, dto);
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
  @Get("selection")
  @Header("Cache-Control", "private, no-store")
  selection(
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() page: PublicSelectionDto,
  ) {
    return this.inventory.publicCatalog(
      businessId,
      undefined,
      undefined,
      page.ids.split(","),
    );
  }
  constructor(private readonly inventory: InventoryService) {}
  @Get() list(
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() page: PublicProductPageDto,
  ) {
    return this.inventory.publicCatalog(businessId, page.after, page.q);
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
  @Get("products")
  @Header("Cache-Control", "private, no-store")
  products(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Query() page: MaterialProductPageDto,
  ) {
    return this.inventory.materialProducts(
      user,
      businessId,
      appointmentId,
      page.after,
      page.q,
      false,
      page.sku,
    );
  }
  @Get("operator")
  @Header("Cache-Control", "private, no-store")
  operatorContext(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
  ) {
    return this.inventory.consumption(user, businessId, appointmentId, true);
  }
  @Get("operator/products")
  @Header("Cache-Control", "private, no-store")
  operatorProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Query() page: MaterialProductPageDto,
  ) {
    return this.inventory.materialProducts(
      user,
      businessId,
      appointmentId,
      page.after,
      page.q,
      true,
      page.sku,
    );
  }
  @Get("suggestions/:serviceId")
  @Header("Cache-Control", "private, no-store")
  suggestions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Param("serviceId", ResourceIdPipe) serviceId: string,
  ) {
    return this.inventory.materialSuggestions(
      user,
      businessId,
      appointmentId,
      serviceId,
    );
  }
  @Get("operator/suggestions/:serviceId")
  @Header("Cache-Control", "private, no-store")
  operatorSuggestions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Param("serviceId", ResourceIdPipe) serviceId: string,
  ) {
    return this.inventory.materialSuggestions(
      user,
      businessId,
      appointmentId,
      serviceId,
      true,
    );
  }
  @Get("formulas")
  @Header("Cache-Control", "private, no-store")
  formulas(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Query() page: MaterialProductPageDto,
  ) {
    return this.inventory.appointmentFormulas(
      user,
      businessId,
      appointmentId,
      false,
      page.after,
    );
  }
  @Get("operator/formulas")
  @Header("Cache-Control", "private, no-store")
  operatorFormulas(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Query() page: MaterialProductPageDto,
  ) {
    return this.inventory.appointmentFormulas(
      user,
      businessId,
      appointmentId,
      true,
      page.after,
    );
  }
  @Get("formulas/:sourceId/:serviceId")
  @Header("Cache-Control", "private, no-store")
  formulaDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Param("sourceId", ResourceIdPipe) sourceId: string,
    @Param("serviceId", ResourceIdPipe) serviceId: string,
  ) {
    return this.inventory.formulaDraft(
      user,
      businessId,
      appointmentId,
      sourceId,
      serviceId,
    );
  }
  @Get("operator/formulas/:sourceId/:serviceId")
  @Header("Cache-Control", "private, no-store")
  operatorFormulaDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Param("sourceId", ResourceIdPipe) sourceId: string,
    @Param("serviceId", ResourceIdPipe) serviceId: string,
  ) {
    return this.inventory.formulaDraft(
      user,
      businessId,
      appointmentId,
      sourceId,
      serviceId,
      true,
    );
  }
  @Get("corrections")
  @Header("Cache-Control", "private, no-store")
  correctionHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Query("before") before?: string,
  ) {
    return this.inventory.correctionHistory(
      user,
      businessId,
      appointmentId,
      before,
    );
  }
  @Post("corrections")
  @Header("Cache-Control", "private, no-store")
  confirmCorrection(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: ConfirmMaterialCorrectionDto,
  ) {
    return this.inventory.confirmCorrection(
      user,
      businessId,
      appointmentId,
      dto,
    );
  }
  @Post("correction-preview")
  @Header("Cache-Control", "private, no-store")
  correctionPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: MaterialCorrectionPreviewDto,
  ) {
    return this.inventory.correctionPreview(
      user,
      businessId,
      appointmentId,
      dto,
    );
  }
  @Post("preview")
  @Header("Cache-Control", "private, no-store")
  consumptionPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: AppointmentConsumptionDto,
  ) {
    return this.inventory.consumptionPreview(
      user,
      businessId,
      appointmentId,
      dto,
    );
  }
  @Post("operator/preview")
  @Header("Cache-Control", "private, no-store")
  operatorConsumptionPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: AppointmentConsumptionDto,
  ) {
    return this.inventory.consumptionPreview(
      user,
      businessId,
      appointmentId,
      dto,
      true,
    );
  }
  @Post("operator")
  @Header("Cache-Control", "private, no-store")
  operatorConsume(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("appointmentId", ResourceIdPipe) appointmentId: string,
    @Body() dto: AppointmentConsumptionDto,
  ) {
    return this.inventory.consume(user, businessId, appointmentId, dto, true);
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

@Controller("businesses/:businessId/customers/:customerId/formulas")
export class CustomerFormulasController {
  constructor(private readonly inventory: InventoryService) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("customerId", ResourceIdPipe) customerId: string,
    @Query() page: MaterialProductPageDto,
  ) {
    return this.inventory.customerFormulas(
      user,
      businessId,
      customerId,
      page.after,
    );
  }
}
