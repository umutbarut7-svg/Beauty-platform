/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  ValidateIf,
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import {
  rememberCheckout,
  unreadCheckouts,
  acknowledgeCheckout,
} from "../checkout-receipts.js";
import { productRequests } from "../appointments/booking-basket.js";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MonetizationService } from "./monetization.service.js";
import { orderInput, orderSummary } from "./product-order-value.js";

class ItemDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedVariant?: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) productId!: string;
  @IsInt() @Min(1) @Max(99) quantity!: number;
  @IsString() @Matches(/^\d{1,10}(?:\.\d{1,2})?$/) price!: string;
}
class SeenDto {
  @IsIn(["pickup", "booking"]) kind!: "pickup" | "booking";
  @IsString() @Matches(/^[A-Za-z0-9_-]{1,64}$/) id!: string;
}
class OrderDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  rememberReceipt?: boolean;
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/) requestId!: string;
  @IsIn(["TRY"]) currency!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  products!: ItemDto[];
}
const include = {
  business: { select: { name: true } },
  ticket: {
    select: {
      lines: {
        select: { referenceId: true, returns: { select: { quantity: true } } },
      },
    },
  },
} as const;
type OrderRow = Prisma.ProductOrderGetPayload<{ include: typeof include }>;
function receipt(row: OrderRow, customer: boolean) {
  return {
    id: row.id,
    businessId: row.businessId,
    businessName: row.business.name,
    currency: row.currency,
    createdAt: row.createdAt,
    ticketId: row.ticketId,
    ...(customer ? { requestId: row.requestId } : {}),
    ...orderSummary(row.products, row.status, row.ticket?.lines ?? []),
  };
}
@Injectable()
export class ProductOrdersService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly sales: MonetizationService,
  ) {}
  async unread(user: AuthenticatedUser) {
    const page = await unreadCheckouts(this.db, user);
    const items = await Promise.all(
      page.items.map(async (item) => {
        if (item.kind === "booking") return item;
        const row = await this.db.productOrder.findFirst({
          where: { id: item.id, userId: user.id, businessId: item.businessId },
          include,
        });
        if (!row) throw new NotFoundException("Order unavailable");
        return { kind: item.kind, ...receipt(row, true) };
      }),
    );
    return { items, more: page.more };
  }
  seen(user: AuthenticatedUser, businessId: string, dto: SeenDto) {
    return acknowledgeCheckout(this.db, user, businessId, dto.kind, dto.id);
  }
  async place(user: AuthenticatedUser, businessId: string, input: OrderDto) {
    if (user.role !== "CUSTOMER")
      throw new ForbiddenException("Customer account required");
    const { requestId, currency } = input;
    const { products, requestHash } = orderInput(
      businessId,
      currency,
      input.products,
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["product-order", user.id, requestId]),
        );
        const previous = await tx.productOrder.findUnique({
          where: { userId_requestId: { userId: user.id, requestId } },
          include,
        });
        if (previous) {
          if (previous.requestHash !== requestHash)
            throw new ConflictException("Order request already used");
          return receipt(previous, true);
        }
        const business = await tx.business.findFirst({
          where: { id: businessId, currency, isPublic: true, status: "ACTIVE" },
          select: { id: true },
        });
        if (!business) throw new NotFoundException("Store unavailable");
        const snapshot = await productRequests(
          tx,
          businessId,
          currency,
          products,
        );
        const row = await tx.productOrder.create({
          data: {
            businessId,
            userId: user.id,
            requestId,
            requestHash,
            currency,
            products: snapshot,
          },
          include,
        });
        if (input.rememberReceipt)
          await rememberCheckout(
            tx,
            user,
            businessId,
            "pickup",
            requestId,
            row.id,
          );
        await this.audit(tx, user, businessId, row.id, "place");
        return receipt(row, true);
      },
      { isolationLevel: "ReadCommitted" },
    );
  }
  async list(user: AuthenticatedUser, businessId?: string, after?: string) {
    if (businessId)
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "financial:read",
      );
    const where = businessId ? { businessId } : { userId: user.id };
    if (after !== undefined) {
      if (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
        throw new BadRequestException("Invalid order cursor");
      if (
        !(await this.db.productOrder.findFirst({
          where: { ...where, id: after },
          select: { id: true },
        }))
      )
        throw new NotFoundException("Unknown order cursor");
    }
    const rows = await this.db.productOrder.findMany({
      where,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 31,
      include,
    });
    return {
      items: rows.slice(0, 30).map((row) => receipt(row, !businessId)),
      nextCursor: rows.length > 30 ? rows[29]!.id : null,
    };
  }
  async cancel(user: AuthenticatedUser, businessId: string, id: string) {
    const customer = user.role === "CUSTOMER";
    if (!customer)
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "financial:manage",
      );
    const where = { businessId, id, ...(customer ? { userId: user.id } : {}) };
    return this.db.$transaction(async (tx: PrismaService) => {
      const changed = await tx.productOrder.updateMany({
        where: { ...where, status: "PENDING", ticketId: null },
        data: { status: "CANCELLED" },
      });
      const row = await tx.productOrder.findFirst({ where, include });
      if (!row) throw new NotFoundException("Order not found");
      if (row.status !== "CANCELLED")
        throw new ConflictException("Delivered orders require a return");
      if (changed.count === 1)
        await this.audit(tx, user, businessId, id, "cancel");
      return receipt(row, customer);
    });
  }
  async deliver(user: AuthenticatedUser, businessId: string, id: string) {
    await this.sales.deliverProductOrder(user, businessId, id);
    const row = await this.db.productOrder.findFirst({
      where: { id, businessId, status: "DELIVERED" },
      include,
    });
    if (!row) throw new NotFoundException("Order not found");
    return receipt(row, false);
  }
  private async audit(
    tx: PrismaService,
    user: AuthenticatedUser,
    businessId: string,
    id: string,
    action: "place" | "cancel",
  ) {
    await tx.auditLog.create({
      data: {
        businessId,
        actorId: user.id,
        actorType: "USER",
        action: "product_order." + action,
        resourceType: "ProductOrder",
        resourceId: id,
        result: "SUCCEEDED",
      },
    });
  }
}
@Controller()
export class ProductOrdersController {
  constructor(private readonly orders: ProductOrdersService) {}
  @Get("customer/checkout-receipts")
  @Header("Cache-Control", "private, no-store")
  unread(@CurrentUser() user: AuthenticatedUser) {
    return this.orders.unread(user);
  }
  @Post("businesses/:businessId/checkout-receipts/seen")
  @Header("Cache-Control", "private, no-store")
  seen(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: SeenDto,
  ) {
    return this.orders.seen(user, businessId, dto);
  }
  @Get("product-orders")
  @Header("Cache-Control", "private, no-store")
  mine(@CurrentUser() user: AuthenticatedUser, @Query("after") after?: string) {
    return this.orders.list(user, undefined, after);
  }
  @Get("businesses/:businessId/product-orders")
  @Header("Cache-Control", "private, no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("after") after?: string,
  ) {
    return this.orders.list(user, businessId, after);
  }
  @Post("businesses/:businessId/product-orders")
  place(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() input: OrderDto,
  ) {
    return this.orders.place(user, businessId, input);
  }
  @Post("businesses/:businessId/product-orders/:id/cancel")
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.orders.cancel(user, businessId, id);
  }
  @Post("businesses/:businessId/product-orders/:id/deliver")
  deliver(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("id", ResourceIdPipe) id: string,
  ) {
    return this.orders.deliver(user, businessId, id);
  }
}
