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
import { PurchaseDeliveryDto } from "../inventory/inventory.dto.js";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { B2BService } from "./b2b.service.js";
import {
  B2BPageDto,
  B2BCatalogPageDto,
  QuoteCancelDto,
  QuotePageDto,
  QuoteReplyDto,
  QuoteRequestDto,
  RecordPurchaseDto,
  SupplierProfileDto,
} from "./b2b.dto.js";
@Controller("businesses/:businessId/b2b")
export class B2BController {
  constructor(private readonly b2b: B2BService) {}
  @Get("profile") profile(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
  ) {
    return this.b2b.profile(u, b);
  }
  @Patch("profile") save(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: SupplierProfileDto,
  ) {
    return this.b2b.saveProfile(u, b, dto);
  }
  @Get("suppliers") suppliers(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Query() p: B2BCatalogPageDto,
  ) {
    return this.b2b.suppliers(u, b, p);
  }
  @Get("suppliers/:supplierId/products") products(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("supplierId", ResourceIdPipe) s: string,
    @Query() p: B2BCatalogPageDto,
  ) {
    return this.b2b.products(u, b, s, p);
  }
  @Post("quotes")
  @Header("Cache-Control", "private, no-store")
  request(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: QuoteRequestDto,
  ) {
    return this.b2b.requestQuote(u, b, dto);
  }
  @Get("quotes")
  @Header("Cache-Control", "private, no-store")
  quotes(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Query() p: QuotePageDto,
  ) {
    return this.b2b.quotes(u, b, p);
  }
  @Get("quotes/:quoteId/stock-products")
  @Header("Cache-Control", "private, no-store")
  stockProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("quoteId", ResourceIdPipe) quoteId: string,
    @Query() page: B2BPageDto,
  ) {
    return this.b2b.stockProducts(user, businessId, quoteId, page);
  }
  @Post("quotes/:quoteId/purchase")
  @Header("Cache-Control", "private, no-store")
  recordPurchase(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("quoteId", ResourceIdPipe) quoteId: string,
    @Body() dto: RecordPurchaseDto,
  ) {
    return this.b2b.recordPurchase(user, businessId, quoteId, dto);
  }
  @Post("quotes/:quoteId/receipts")
  @Header("Cache-Control", "private, no-store")
  receivePurchase(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("quoteId", ResourceIdPipe) quoteId: string,
    @Body() dto: PurchaseDeliveryDto,
  ) {
    return this.b2b.receivePurchase(user, businessId, quoteId, dto);
  }
  @Post("quotes/:quoteId/reply")
  @Header("Cache-Control", "private, no-store")
  reply(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("quoteId", ResourceIdPipe) q: string,
    @Body() dto: QuoteReplyDto,
  ) {
    return this.b2b.reply(u, b, q, dto);
  }
  @Post("quotes/:quoteId/cancel")
  @Header("Cache-Control", "private, no-store")
  cancel(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Param("quoteId", ResourceIdPipe) q: string,
    @Body() dto: QuoteCancelDto,
  ) {
    return this.b2b.cancel(u, b, q, dto.expectedRevision);
  }
}
