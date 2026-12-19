/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  planMaterialCorrection,
  correctionMovementOrder,
  effectiveMaterialReceipt,
  materialRecord,
} from "./material-correction.js";
import { materialCostPreview } from "./material-cost-preview.js";
import { capturedFormulas } from "./formula-history.js";
import { productThumbnail } from "./product-thumbnail.js";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  publicProductVariant,
  optionalStockVariant,
} from "./public-product-variant.js";
import { stockReceipts } from "./stock-receipts.js";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { COLOR_CODE, QUANTITY } from "./inventory-quantities.js";
import { normalizeProductVariant, retailBarcode } from "@beauty-platform/types";
import { assertB2BStockVariant, b2bVariantSelect } from "../b2b/b2b-variant.js";
import type {
  AppointmentConsumptionDto,
  ImportProductsDto,
  MaterialRecipeDto,
  MaterialCorrectionPreviewDto,
  ConfirmMaterialCorrectionDto,
  ProductCostDto,
  PurchaseDeliveryDto,
  StockMovementDto,
  UpdateProductDto,
} from "./inventory.dto.js";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
import { inventoryEnabled } from "./inventory-policy.js";
import { readServiceContribution } from "./service-contribution.js";
const MAX_STOCK = new Prisma.Decimal("999999999999.999");
const publicSelect = {
  publicThumbnail: true,
  ...b2bVariantSelect,
  id: true,
  sku: true,
  name: true,
  description: true,
  price: true,
  currency: true,
  unit: true,
  stockQuantity: true,
} as const;

@Injectable()
export class InventoryService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}
  private enabled() {
    if (!inventoryEnabled())
      throw new ServiceUnavailableException("INVENTORY_DISABLED");
  }
  private async access(
    user: AuthenticatedUser,
    businessId: string,
    write = false,
  ) {
    this.enabled();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      write ? "inventory:manage" : "inventory:read",
    );
  }
  async list(
    user: AuthenticatedUser,
    businessId: string,
    after?: string,
    lowStock = false,
  ) {
    await this.access(user, businessId);
    const products = this.db.catalogProduct;
    const rows = await products.findMany({
      where: {
        businessId,
        ...(after ? { id: { gt: after } } : {}),
        ...(lowStock
          ? {
              isActive: true,
              stockQuantity: { lte: products.fields.lowStockThreshold },
            }
          : {}),
      },
      omit: { unitCost: true, costCurrency: true },
      orderBy: { id: "asc" },
      take: 51,
    });
    return {
      items: rows
        .slice(0, 50)
        .map((row) => ({ ...row, ...optionalStockVariant(row) })),
      nextCursor: rows.length > 50 ? rows[49]!.id : null,
    };
  }
  async lookupBySku(user: AuthenticatedUser, businessId: string, sku: string) {
    await this.access(user, businessId);
    if (
      typeof sku !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(sku)
    )
      throw new BadRequestException("Invalid product code");
    const row = await this.db.catalogProduct.findUnique({
      where: { businessId_sku: { businessId, sku } },
      omit: { unitCost: true, costCurrency: true },
    });
    return {
      businessId,
      sku,
      product: row ? { ...row, ...optionalStockVariant(row) } : null,
    };
  }
  async serviceContribution(
    user: AuthenticatedUser,
    businessId: string,
    after?: string,
    days: "1" | "7" | "30" = "30",
  ) {
    this.enabled();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (days !== "1" && days !== "7" && days !== "30")
      throw new BadRequestException("Invalid contribution period");
    const now = Date.now();
    const parts = after?.split(".") ?? [];
    const [scope, stamp, service, currency, cursorDays] = parts;
    const end = after ? Number(stamp) : now;
    if (
      after &&
      (scope !== businessId ||
        parts.length !== (days === "30" ? 4 : 5) ||
        cursorDays !== (days === "30" ? undefined : days) ||
        !service ||
        !currency ||
        !Number.isSafeInteger(end) ||
        end > now ||
        now - end > 86400000)
    )
      throw new BadRequestException("Invalid or expired contribution cursor");
    return readServiceContribution(
      this.db,
      businessId,
      new Date(end - Number(days) * 86400000),
      new Date(end),
      service,
      currency,
      Number(days) as 1 | 7 | 30,
    );
  }

  async productCost(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
  ) {
    await this.access(user, businessId);
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const product = await this.db.catalogProduct.findFirst({
      where: { businessId, id: productId },
      select: {
        id: true,
        revision: true,
        unit: true,
        currency: true,
        unitCost: true,
        costCurrency: true,
      },
    });
    if (!product) throw new NotFoundException("Product not found");
    return product;
  }

  async setProductCost(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    dto: ProductCostDto,
  ) {
    this.enabled();
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "inventory:manage",
        tx,
      );
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "financial:manage",
        tx,
      );
      const updated = await tx.catalogProduct.updateMany({
        where: { businessId, id: productId, revision: dto.expectedRevision },
        data: {
          unitCost: dto.unitCost,
          costCurrency: dto.currency,
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1)
        throw new ConflictException("Product changed; reload before saving");
      await tx.auditLog.create({
        data: {
          businessId,
          actorId: user.id,
          actorType: "USER",
          action: "INVENTORY_UNIT_COST_SET",
          resourceType: "CatalogProduct",
          resourceId: productId,
          result: "SUCCEEDED",
        },
      });
      return tx.catalogProduct.findFirstOrThrow({
        where: { businessId, id: productId },
        select: {
          id: true,
          revision: true,
          unit: true,
          currency: true,
          unitCost: true,
          costCurrency: true,
        },
      });
    });
  }

  async lowStockOverview(user: AuthenticatedUser, businessId: string) {
    await this.access(user, businessId);
    const products = this.db.catalogProduct;
    const rows = await products.findMany({
      where: {
        businessId,
        isActive: true,
        stockQuantity: { lte: products.fields.lowStockThreshold },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        name: true,
        unit: true,
        stockQuantity: true,
        lowStockThreshold: true,
      },
      take: 21,
    });
    return {
      products: rows
        .slice(0, 20)
        .map(({ name, unit, stockQuantity, lowStockThreshold }) => ({
          name,
          unit,
          quantity: stockQuantity.toNumber(),
          minimumShortfall: lowStockThreshold.minus(stockQuantity).toString(),
        })),
      hasMore: rows.length > 20,
    };
  }
  async publicCatalog(
    businessId: string,
    after?: string,
    query?: string,
    ids?: string[],
  ) {
    this.enabled();
    if (
      ids &&
      (after !== undefined ||
        query !== undefined ||
        !ids.length ||
        ids.length > 20 ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id)))
    )
      throw new BadRequestException("Invalid product selection");
    const term = query?.trim();
    if (
      query !== undefined &&
      (!term ||
        term.length < 2 ||
        term.length > 80 ||
        [...term].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
    )
      throw new BadRequestException("Invalid product search");
    // Prisma contains uses LIKE/ILIKE. Treat user-entered wildcard characters
    // literally so a '%' or '_' cannot silently match unrelated inventory.
    const literal = term?.replace(/[\\%_]/g, "\\$&");
    const business = await this.db.business.findFirst({
      where: { id: businessId, isPublic: true, status: "ACTIVE" },
      select: { id: true },
    });
    if (!business) throw new NotFoundException("Catalog unavailable");
    const rows = await this.db.catalogProduct.findMany({
      where: {
        businessId,
        isActive: true,
        isPublic: true,
        ...(ids ? { id: { in: ids } } : {}),
        ...(term && literal
          ? {
              OR: [
                { name: { contains: literal, mode: "insensitive" as const } },
                { brand: { contains: literal, mode: "insensitive" as const } },
                { sku: { equals: term, mode: "insensitive" as const } },
                {
                  colorCode: {
                    contains: literal,
                    mode: "insensitive" as const,
                  },
                },
                {
                  modelName: {
                    contains: literal,
                    mode: "insensitive" as const,
                  },
                },
                {
                  seriesName: {
                    contains: literal,
                    mode: "insensitive" as const,
                  },
                },
                {
                  lengthCm: { contains: literal, mode: "insensitive" as const },
                },
              ],
            }
          : {}),
        ...(after ? { id: { gt: after } } : {}),
      },
      select: publicSelect,
      orderBy: { id: "asc" },
      take: 51,
    });
    const items = rows.slice(0, 50).map(({ stockQuantity, ...product }) => ({
      ...product,
      ...publicProductVariant(product),
      availability: stockQuantity.gt(0) ? "IN_STOCK" : "OUT_OF_STOCK",
    }));
    return { items, nextCursor: rows.length > 50 ? rows[49]!.id : null };
  }
  private quantity(value: string, unit: string) {
    const quantity = new Prisma.Decimal(value);
    if (
      quantity.lt(0) ||
      quantity.gt(MAX_STOCK) ||
      (unit === "UNIT" && !quantity.isInteger())
    )
      throw new BadRequestException("Invalid stock quantity for unit");
    return quantity;
  }
  // The operation receipt and all writes commit together. Unique key/serialization
  // races retry the transaction; callers receive exactly the stored receipt.
  private async operation(
    user: AuthenticatedUser,
    businessId: string,
    key: string,
    type: string,
    payload: unknown,
    action: (
      tx: Prisma.TransactionClient,
      operationId: string,
    ) => Promise<Prisma.InputJsonValue>,
    authorize?: (tx: Prisma.TransactionClient) => Promise<void>,
    receiptOnly = false,
  ) {
    const keyHash = digest(key),
      requestHash = digest(JSON.stringify([user.id, type, payload]));
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.db.$transaction(
          async (tx: Prisma.TransactionClient) => {
            await authorize?.(tx);
            const prior = await tx.inventoryOperation.findUnique({
              where: { businessId_keyHash: { businessId, keyHash } },
            });
            // Never dispatch a write from a receipt lookup, including when
            // the original HTTP request was lost before reaching the server.
            if (receiptOnly) {
              if (
                !prior ||
                prior.actorId !== user.id ||
                prior.type !== type ||
                prior.requestHash !== requestHash
              )
                throw new NotFoundException("Inventory receipt unavailable");
              return prior.response;
            }
            if (prior) {
              if (prior.requestHash !== requestHash)
                throw new ConflictException(
                  "Operation key reused with different input",
                );
              return prior.response;
            }
            const operation = await tx.inventoryOperation.create({
              data: {
                businessId,
                keyHash,
                requestHash,
                actorId: user.id,
                type,
                response: {},
              },
            });
            const response = await action(tx, operation.id);
            await tx.inventoryOperation.update({
              where: { id: operation.id },
              data: { response },
            });
            return response;
          },
          { isolationLevel: "Serializable", timeout: 15000 },
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(error.code)
        ) {
          if (attempt < 4) continue;
          throw new ConflictException(
            "Concurrent inventory change; reload and retry with the same key",
          );
        }
        throw error;
      }
    }
    throw new ConflictException("Inventory operation not completed");
  }
  async importProducts(
    user: AuthenticatedUser,
    businessId: string,
    dto: ImportProductsDto,
    confirmed = false,
    receiptOnly = false,
  ) {
    await this.access(user, businessId, true);
    if (
      confirmed &&
      (!/^web-import:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        dto.idempotencyKey,
      ) ||
        dto.products.some((p) => p.isPublic === true))
    )
      throw new BadRequestException("Invalid confirmed import");
    const withCost = dto.products.some((p) => p.unitCost !== undefined);
    for (const p of dto.products) {
      if (
        (!confirmed &&
          (p.openingQuantity !== undefined || p.unitCost !== undefined)) ||
        (p.openingQuantity !== undefined &&
          (typeof p.openingQuantity !== "string" ||
            !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(p.openingQuantity))) ||
        (p.unitCost !== undefined &&
          (typeof p.unitCost !== "string" ||
            !/^\d{1,10}(?:\.\d{1,6})?$/.test(p.unitCost)))
      )
        throw new BadRequestException("Invalid opening inventory");
      if (p.openingQuantity !== undefined)
        this.quantity(p.openingQuantity, p.unit);
    }
    const products = dto.products.map((p) => {
      const { modelName, seriesName, lengthCm, ...base } = p;
      let variant: ReturnType<typeof normalizeProductVariant>;
      try {
        variant = normalizeProductVariant({ modelName, seriesName, lengthCm });
      } catch {
        throw new BadRequestException("Invalid product variant");
      }
      return {
        ...base,
        ...variant,
        sku: p.sku.toUpperCase(),
        name: p.name.trim(),
        brand: p.brand?.trim(),
        ...(p.colorCode !== undefined
          ? { colorCode: this.colorCode(p.colorCode) }
          : {}),
        ...(p.packageNetQuantity !== undefined
          ? {
              packageNetQuantity: this.packageNet(p.packageNetQuantity, p.unit),
            }
          : {}),
        description: p.description?.trim(),
        price: new Prisma.Decimal(p.price).toFixed(2),
        lowStockThreshold: this.quantity(
          p.lowStockThreshold,
          p.unit,
        ).toString(),
        isPublic: p.isPublic ?? false,
      };
    });
    if (
      products.some((p) => !p.name) ||
      new Set(products.map((p) => p.sku)).size !== products.length
    )
      throw new BadRequestException("Blank name or duplicate SKU in batch");
    return this.operation(
      user,
      businessId,
      dto.idempotencyKey,
      confirmed ? "CONFIRMED_IMPORT" : "IMPORT",
      products,
      async (tx, parentId) => {
        const existing = await tx.catalogProduct.count({
          where: { businessId, sku: { in: products.map((p) => p.sku) } },
        });
        if (existing)
          throw new ConflictException(
            "SKU already exists; no products were imported",
          );
        const ids: string[] = [];
        for (const { openingQuantity, unitCost, ...product } of products) {
          const opening = new Prisma.Decimal(openingQuantity ?? "0");
          const cost =
            unitCost === undefined
              ? {}
              : { unitCost, costCurrency: product.currency };
          const created = await tx.catalogProduct.create({
            data: {
              ...product,
              businessId,
              ...cost,
              ...(openingQuantity === undefined
                ? {}
                : { stockQuantity: opening }),
            },
          });
          ids.push(created.id);
          if (opening.gt(0)) {
            const child = await tx.inventoryOperation.create({
              data: {
                businessId,
                actorId: user.id,
                type: "MOVEMENT",
                keyHash: digest(
                  "opening-stock\0" + parentId + "\0" + created.id,
                ),
                requestHash: digest(
                  JSON.stringify([parentId, created.id, opening.toString()]),
                ),
                response: {
                  kind: "OPENING_STOCK",
                  parentOperationId: parentId,
                  productId: created.id,
                  quantity: opening.toString(),
                },
              },
            });
            await tx.inventoryMovement.create({
              data: {
                businessId,
                productId: created.id,
                operationId: child.id,
                direction: "IN",
                quantity: opening,
                quantityAfter: opening,
                reason: "Açılış sayımı",
                // Cost is frozen only on treatment consumption. Opening movements record quantity alone.
              },
            });
          }
        }
        if (withCost || products.some((p) => p.openingQuantity !== undefined))
          await tx.auditLog.create({
            data: {
              businessId,
              actorId: user.id,
              actorType: "USER",
              action: "INVENTORY_OPENING_IMPORT",
              resourceType: "InventoryOperation",
              resourceId: parentId,
              result: "SUCCEEDED",
              metadata: { products: ids.length, withCost },
            },
          });
        return confirmed
          ? {
              businessId,
              idempotencyKey: dto.idempotencyKey,
              items: ids.map((id, index) => ({
                id,
                sku: products[index]!.sku,
              })),
            }
          : { ids };
      },
      async (tx) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "inventory:manage",
          tx,
        );
        if (withCost)
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "financial:manage",
            tx,
          );
      },
      receiptOnly,
    );
  }
  async update(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    dto: UpdateProductDto,
  ) {
    await this.access(user, businessId, true);
    if (Object.values(dto).some((value) => value === null))
      throw new BadRequestException("Product fields cannot be null");
    const product = await this.db.catalogProduct.findFirst({
      where: { id: productId, businessId },
    });
    if (!product) throw new NotFoundException("Product not found");
    const { expectedRevision, colorCode, packageNetQuantity, ...data } = dto;
    if (data.publicThumbnail !== undefined)
      data.publicThumbnail = await productThumbnail(data.publicThumbnail);
    if (data.b2bThumbnail !== undefined)
      data.b2bThumbnail = await productThumbnail(data.b2bThumbnail);
    if (data.name !== undefined && !data.name.trim())
      throw new BadRequestException("Product name is required");
    if (data.lowStockThreshold !== undefined)
      this.quantity(data.lowStockThreshold, product.unit);
    const changed = await this.db.catalogProduct.updateMany({
      where: { id: productId, businessId, revision: expectedRevision },
      data: {
        ...data,
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(colorCode !== undefined
          ? { colorCode: this.colorCode(colorCode) }
          : {}),
        ...(packageNetQuantity !== undefined
          ? {
              packageNetQuantity: this.packageNet(
                packageNetQuantity,
                product.unit,
              ),
            }
          : {}),
        revision: { increment: 1 },
      },
    });
    if (changed.count !== 1)
      throw new ConflictException("Product changed; reload before saving");
    return { id: productId };
  }
  private packageNet(value: string, unit: string) {
    if (value === "") return null;
    if (
      typeof value !== "string" ||
      !QUANTITY.test(value) ||
      (unit !== "G" && unit !== "ML")
    )
      throw new BadRequestException(
        "Packaging requires a confirmed gram or milliliter quantity",
      );
    const net = this.quantity(value, unit);
    if (!net.gt(0))
      throw new BadRequestException("Positive packaging quantity required");
    return net.toString();
  }
  async move(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    dto: StockMovementDto,
    receiptOnly = false,
  ) {
    await this.access(user, businessId, true);
    if (
      dto.expectedRevision !== undefined &&
      (!Number.isInteger(dto.expectedRevision) ||
        dto.expectedRevision < 0 ||
        dto.expectedRevision > 2147483646)
    )
      throw new BadRequestException("Invalid stock revision");
    if (
      dto.packaging &&
      (dto.expectedRevision === undefined ||
        !QUANTITY.test(dto.packaging.netQuantity) ||
        !/^(?:0|[1-9]\d{0,11})$/.test(dto.packaging.wholePackages) ||
        !QUANTITY.test(dto.packaging.looseQuantity))
    )
      throw new BadRequestException("Invalid packaging conversion");
    const packaging = dto.packaging
      ? {
          netQuantity: new Prisma.Decimal(dto.packaging.netQuantity).toString(),
          wholePackages: dto.packaging.wholePackages,
          looseQuantity: new Prisma.Decimal(
            dto.packaging.looseQuantity,
          ).toString(),
        }
      : undefined;
    const payload = {
      productId,
      ...(packaging ? { packaging } : {}),
      direction: dto.direction,
      quantity: new Prisma.Decimal(dto.quantity).toString(),
      reason: dto.reason.trim(),
      ...(dto.expectedRevision === undefined
        ? {}
        : { expectedRevision: dto.expectedRevision }),
    };
    if (!payload.reason)
      throw new BadRequestException("Movement reason is required");
    return this.operation(
      user,
      businessId,
      dto.idempotencyKey,
      "MOVEMENT",
      payload,
      async (tx, operationId) => {
        const product = await tx.catalogProduct.findFirst({
          where: { id: productId, businessId },
        });
        if (!product) throw new NotFoundException("Product not found");
        if (
          dto.expectedRevision !== undefined &&
          product.revision !== dto.expectedRevision
        )
          throw new ConflictException(
            "Stock revision changed; reload before confirming a new movement",
          );
        const quantity = this.quantity(payload.quantity, product.unit);
        if (!quantity.gt(0))
          throw new BadRequestException("Movement quantity must be positive");
        if (packaging) {
          if (
            !product.packageNetQuantity ||
            !product.packageNetQuantity.eq(packaging.netQuantity) ||
            (product.unit !== "G" && product.unit !== "ML") ||
            !product.packageNetQuantity
              .times(packaging.wholePackages)
              .plus(packaging.looseQuantity)
              .eq(quantity)
          )
            throw new ConflictException(
              "Packaging conversion changed or does not equal actual quantity",
            );
        }
        const after =
          payload.direction === "IN"
            ? product.stockQuantity.plus(quantity)
            : product.stockQuantity.minus(quantity);
        if (after.lt(0) || after.gt(MAX_STOCK))
          throw new ConflictException(
            "Insufficient stock or stock limit exceeded",
          );
        const changed = await tx.catalogProduct.updateMany({
          where: { id: productId, businessId, revision: product.revision },
          data: { stockQuantity: after, revision: { increment: 1 } },
        });
        if (changed.count !== 1)
          throw new ConflictException(
            "Stock changed; retry with the same operation key",
          );
        const movement = await tx.inventoryMovement.create({
          data: {
            businessId,
            productId,
            operationId,
            direction: payload.direction,
            quantity,
            quantityAfter: after,
            reason: payload.reason,
          },
        });
        return {
          movementId: movement.id,
          productId,
          quantityAfter: after.toString(),
          unit: product.unit,
          ...(packaging ? { packaging } : {}),
          ...(dto.expectedRevision === undefined
            ? {}
            : {
                businessId,
                direction: payload.direction,
                quantity: payload.quantity,
                reason: payload.reason,
                expectedRevision: dto.expectedRevision,
              }),
        };
      },
      (tx) =>
        this.permissions.assertBusinessAccess(
          user,
          businessId,
          "inventory:manage",
          tx,
        ),
      receiptOnly,
    );
  }

  async receivePurchase(
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    dto: PurchaseDeliveryDto,
  ) {
    this.enabled();
    const payload = {
      kind: "B2B_PURCHASE_RECEIPT",
      purchaseQuoteId: quoteId,
      expectedRevision: dto.expectedRevision,
      quantity: new Prisma.Decimal(dto.quantity).toString(),
    };
    return this.operation(
      user,
      businessId,
      `purchase-receipt\0${quoteId}\0${dto.idempotencyKey}`,
      "MOVEMENT",
      payload,
      async (tx, operationId) => {
        const purchase = await tx.b2BQuoteRequest.findFirst({
          where: { id: quoteId, buyerBusinessId: businessId },
          select: {
            orderRecordedAt: true,
            stockProductId: true,
            status: true,
            quantity: true,
            receivedQuantity: true,
            revision: true,
            unit: true,
            variantSnapshot: true,
          },
        });
        if (!purchase?.stockProductId || !purchase.orderRecordedAt)
          throw new NotFoundException("Purchase record not found");
        if (
          purchase.status !== "QUOTED" ||
          purchase.revision !== dto.expectedRevision
        )
          throw new ConflictException(
            "Purchase changed; reload before receiving",
          );
        const quantity = this.quantity(payload.quantity, purchase.unit);
        if (
          !quantity.gt(0) ||
          purchase.receivedQuantity.plus(quantity).gt(purchase.quantity)
        )
          throw new BadRequestException(
            "Delivery quantity exceeds the outstanding purchase",
          );
        const product = await tx.catalogProduct.findFirst({
          where: {
            businessId,
            id: purchase.stockProductId,
            unit: purchase.unit,
            isActive: true,
          },
          select: {
            id: true,
            revision: true,
            stockQuantity: true,
            unit: true,
            ...b2bVariantSelect,
          },
        });
        if (!product)
          throw new ConflictException("Receiving stock product is unavailable");
        assertB2BStockVariant(purchase.variantSnapshot, product);
        const after = product.stockQuantity.plus(quantity);
        if (after.gt(MAX_STOCK))
          throw new ConflictException("Stock limit exceeded");
        const changed = await tx.catalogProduct.updateMany({
          where: { businessId, id: product.id, revision: product.revision },
          data: { stockQuantity: after, revision: { increment: 1 } },
        });
        if (changed.count !== 1)
          throw new ConflictException("Stock changed; reload before receiving");
        const receivedQuantity = purchase.receivedQuantity.plus(quantity);
        const updated = await tx.b2BQuoteRequest.updateMany({
          where: {
            id: quoteId,
            buyerBusinessId: businessId,
            status: "QUOTED",
            revision: dto.expectedRevision,
          },
          data: { receivedQuantity, revision: { increment: 1 } },
        });
        if (updated.count !== 1)
          throw new ConflictException(
            "Purchase changed; reload before receiving",
          );
        const movement = await tx.inventoryMovement.create({
          data: {
            businessId,
            operationId,
            productId: product.id,
            direction: "IN",
            quantity,
            quantityAfter: after,
            reason: "B2B ürün teslimatı",
          },
        });
        return {
          ...payload,
          businessId,
          productId: product.id,
          revision: dto.expectedRevision + 1,
          movementId: movement.id,
          receivedQuantity: receivedQuantity.toString(),
          quantityAfter: after.toString(),
        };
      },
      async (tx) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "b2b:manage",
          tx,
        );
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "inventory:manage",
          tx,
        );
      },
    );
  }

  // Internal NUL-separated keys cannot collide with validated manual movement
  // keys. One permanent parent receipt per appointment prevents duplicate use
  // across devices, retries, new client keys and later application sessions.
  private colorCode(value: string) {
    if (typeof value !== "string" || !COLOR_CODE.test(value))
      throw new BadRequestException("Invalid color code");
    return value.trim() || null;
  }
  private consumptionKey(appointmentId: string) {
    return `appointment-consumption\0${appointmentId}`;
  }
  private async recipeState(
    tx: Prisma.TransactionClient,
    businessId: string,
    serviceId: string,
  ) {
    const service = await tx.service.findFirst({
      where: { businessId, id: serviceId, isActive: true },
      select: { id: true },
    });
    if (!service) throw new NotFoundException("Active service not found");
    const recipe = await tx.serviceMaterialRecipe.findUnique({
      where: { businessId_serviceId: { businessId, serviceId } },
      select: {
        revision: true,
        items: {
          select: {
            productId: true,
            quantity: true,
            unit: true,
            sku: true,
            brand: true,
            colorCode: true,
            product: {
              select: {
                name: true,
                isActive: true,
                sku: true,
                unit: true,
                brand: true,
                colorCode: true,
                modelName: true,
                seriesName: true,
                lengthCm: true,
              },
            },
          },
          orderBy: { productId: "asc" },
        },
      },
    });
    return {
      businessId,
      serviceId,
      revision: recipe?.revision ?? 0,
      items: (recipe?.items ?? []).map(({ product, ...item }) => ({
        ...item,
        productName: product.name,
        ...(product.modelName ? { modelName: product.modelName } : {}),
        ...(product.seriesName ? { seriesName: product.seriesName } : {}),
        ...(product.lengthCm ? { lengthCm: product.lengthCm } : {}),
        variantAvailable:
          product.isActive &&
          product.sku === item.sku &&
          product.unit === item.unit &&
          product.brand === item.brand &&
          product.colorCode === item.colorCode,
      })),
    };
  }
  async materialRecipe(
    user: AuthenticatedUser,
    businessId: string,
    serviceId: string,
  ) {
    this.enabled();
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "inventory:manage",
        tx,
      );
      return this.recipeState(tx, businessId, serviceId);
    });
  }
  async setMaterialRecipe(
    user: AuthenticatedUser,
    businessId: string,
    serviceId: string,
    dto: MaterialRecipeDto,
  ) {
    this.enabled();
    if (
      !Number.isInteger(dto.expectedRevision) ||
      dto.expectedRevision < 0 ||
      dto.expectedRevision > 2147483646 ||
      !Array.isArray(dto.items) ||
      dto.items.length > 50 ||
      new Set(dto.items.map((item) => item.productId)).size !== dto.items.length
    )
      throw new BadRequestException("Invalid material recipe");
    try {
      return await this.db.$transaction(
        async (tx: Prisma.TransactionClient) => {
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "inventory:manage",
            tx,
          );
          const prior = await this.recipeState(tx, businessId, serviceId);
          if (prior.revision !== dto.expectedRevision)
            throw new ConflictException("Recipe changed; reload before saving");
          const products = await tx.catalogProduct.findMany({
            where: {
              businessId,
              isActive: true,
              id: { in: dto.items.map((item) => item.productId) },
            },
            select: {
              id: true,
              unit: true,
              sku: true,
              brand: true,
              colorCode: true,
            },
          });
          const items = dto.items.map((item) => {
            const product = products.find((p) => p.id === item.productId);
            if (!product)
              throw new NotFoundException("Active recipe product not found");
            if (
              item.expectedVariant !==
              JSON.stringify([
                product.sku,
                product.unit,
                product.brand,
                product.colorCode,
              ])
            )
              throw new ConflictException(
                "Recipe product variant changed; reload before saving",
              );
            const quantity = this.quantity(item.quantity, product.unit);
            if (!quantity.gt(0))
              throw new BadRequestException("Recipe quantity must be positive");
            return {
              businessId,
              serviceId,
              productId: product.id,
              quantity,
              unit: product.unit,
              sku: product.sku,
              brand: product.brand,
              colorCode: product.colorCode,
            };
          });
          if (!prior.revision) {
            await tx.serviceMaterialRecipe.create({
              data: { businessId, serviceId },
            });
          } else {
            const changed = await tx.serviceMaterialRecipe.updateMany({
              where: { businessId, serviceId, revision: dto.expectedRevision },
              data: { revision: { increment: 1 } },
            });
            if (changed.count !== 1)
              throw new ConflictException(
                "Recipe changed; reload before saving",
              );
            await tx.serviceMaterialRecipeItem.deleteMany({
              where: { businessId, serviceId },
            });
          }
          if (items.length)
            await tx.serviceMaterialRecipeItem.createMany({ data: items });
          await tx.auditLog.create({
            data: {
              businessId,
              actorId: user.id,
              actorType: "USER",
              action: "SERVICE_MATERIAL_RECIPE_SET",
              resourceType: "Service",
              resourceId: serviceId,
              metadata: {
                previousRevision: prior.revision,
                revision: prior.revision + 1,
                previousItemCount: prior.items.length,
                itemCount: items.length,
              },
              result: "SUCCEEDED",
            },
          });
          return this.recipeState(tx, businessId, serviceId);
        },
        { isolationLevel: "Serializable", timeout: 10000 },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException("Recipe changed; reload before saving");
      throw error;
    }
  }
  async materialSuggestions(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    serviceId: string,
    operator = false,
  ) {
    this.enabled();
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      const target = await this.consumptionAccess(
        tx,
        user,
        businessId,
        appointmentId,
        true,
        operator,
      );
      if (
        target.status !== "COMPLETED" ||
        ![target.serviceId, ...target.additionalServiceIds].includes(serviceId)
      )
        throw new ConflictException(
          "Recipe does not match this completed visit",
        );
      const receipt = await tx.inventoryOperation.findUnique({
        where: {
          businessId_keyHash: {
            businessId,
            keyHash: digest(this.consumptionKey(appointmentId)),
          },
        },
        select: { id: true },
      });
      if (receipt) throw new ConflictException("Materials already recorded");
      const recipe = await this.recipeState(tx, businessId, serviceId);
      const products = await tx.catalogProduct.findMany({
        where: {
          businessId,
          isActive: true,
          id: { in: recipe.items.map((item) => item.productId) },
        },
        select: {
          businessId: true,
          id: true,
          name: true,
          sku: true,
          brand: true,
          colorCode: true,
          modelName: true,
          seriesName: true,
          lengthCm: true,
          packageNetQuantity: true,
          unit: true,
          stockQuantity: true,
          isActive: true,
          ...(!operator ? { lowStockThreshold: true } : {}),
        },
      });
      const items = recipe.items.map((item) => {
        const product = products.find((p) => p.id === item.productId);
        if (
          !product ||
          product.unit !== item.unit ||
          product.sku !== item.sku ||
          product.brand !== item.brand ||
          product.colorCode !== item.colorCode
        )
          throw new ConflictException(
            "A recipe variant has changed; update the recipe or select products manually",
          );
        return { product, quantity: item.quantity };
      });
      return {
        businessId,
        appointmentId,
        serviceId,
        revision: recipe.revision,
        items,
      };
    });
  }
  private async consumptionAccess(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    write: boolean,
    operator = false,
  ) {
    if (operator) {
      const grant = await tx.ticketOperator.findFirst({
        where: { businessId, userId: user.id, business: { status: "ACTIVE" } },
        select: { businessId: true },
      });
      if (!grant) throw new ForbiddenException("Ticket entry access denied");
    } else {
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        write ? "inventory:manage" : "inventory:read",
        tx,
      );
    }
    const appointment = await tx.appointment.findFirst({
      where: {
        id: appointmentId,
        businessId,
        ...(operator ? { status: "COMPLETED", ticket: null } : {}),
      },
      select: {
        id: true,
        status: true,
        serviceId: true,
        additionalServiceIds: true,
        businessCustomerId: true,
        currency: true,
        startsAt: true,
        service: { select: { name: true } },
        staff: { select: { displayName: true } },
      },
    });
    if (!appointment) throw new NotFoundException("Appointment not found");
    return appointment;
  }
  // Only the material-entry fields are exposed. An explicit desk grant never
  // yields inventory management, sales prices, unit costs or customer data.
  async materialProducts(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    after?: string,
    query?: string,
    operator = false,
    barcode?: string,
  ) {
    this.enabled();
    if (
      barcode !== undefined &&
      (!retailBarcode(barcode) || query !== undefined || after !== undefined)
    )
      throw new BadRequestException("Invalid exact material barcode");
    const q = query?.trim();
    if (query !== undefined && (!q || q.length > 80))
      throw new BadRequestException("Invalid materials search");
    const escaped = q?.replace(/[\\%_]/g, (character) => "\\" + character);
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.consumptionAccess(
        tx,
        user,
        businessId,
        appointmentId,
        false,
        operator,
      );
      const rows = await tx.catalogProduct.findMany({
        where: {
          businessId,
          isActive: true,
          ...(barcode !== undefined ? { sku: barcode } : {}),
          ...(after ? { id: { gt: after } } : {}),
          ...(escaped
            ? {
                OR: [
                  { name: { contains: escaped, mode: "insensitive" as const } },
                  {
                    brand: { contains: escaped, mode: "insensitive" as const },
                  },
                  { sku: { contains: escaped, mode: "insensitive" as const } },
                  {
                    colorCode: {
                      contains: escaped,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    modelName: {
                      contains: escaped,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    seriesName: {
                      contains: escaped,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    lengthCm: {
                      contains: escaped,
                      mode: "insensitive" as const,
                    },
                  },
                ],
              }
            : {}),
        },
        select: {
          businessId: true,
          id: true,
          name: true,
          sku: true,
          brand: true,
          colorCode: true,
          modelName: true,
          seriesName: true,
          lengthCm: true,
          packageNetQuantity: true,
          unit: true,
          stockQuantity: true,
          isActive: true,
          ...(!operator ? { lowStockThreshold: true } : {}),
        },
        orderBy: { id: "asc" },
        take: 51,
      });
      return {
        items: rows.slice(0, 50),
        nextCursor: rows.length > 50 ? rows[49]!.id : null,
      };
    });
  }
  async consumption(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    operator = false,
  ) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const appointment = await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          false,
          operator,
        );
        const additional = appointment.additionalServiceIds.length
          ? await tx.service.findMany({
              where: {
                businessId,
                id: { in: appointment.additionalServiceIds },
              },
              select: { id: true, name: true },
            })
          : [];
        const services = [
          {
            serviceId: appointment.serviceId,
            serviceName: appointment.service.name,
          },
          ...additional.map(({ id, name }) => ({
            serviceId: id,
            serviceName: name,
          })),
        ];

        const state = await this.materialReceipt(tx, businessId, appointmentId);
        return { services, consumption: state?.effective ?? null };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  private revisionReceipt(
    original: Prisma.JsonValue | undefined,
    latest:
      | {
          operationId: string;
          previousOperationId: string;
          revision: number;
          createdAt: Date;
          operation: { type: string; response: Prisma.JsonValue };
        }
      | undefined
      | null,
    includeZero = false,
  ) {
    if (!latest) return original;
    const response = materialRecord(latest.operation.response);
    if (
      !response ||
      latest.operation.type !== "MOVEMENT" ||
      response.operationId !== latest.operationId ||
      response.previousOperationId !== latest.previousOperationId ||
      response.revision !== latest.revision ||
      response.createdAt !== latest.createdAt.toISOString()
    )
      throw new ConflictException(
        "Material correction revision is inconsistent",
      );
    return effectiveMaterialReceipt(original, response, includeZero);
  }

  private async materialReceipt(
    tx: Prisma.TransactionClient,
    businessId: string,
    appointmentId: string,
    includeZero = false,
  ) {
    const receipt = await tx.inventoryOperation.findUnique({
      where: {
        businessId_keyHash: {
          businessId,
          keyHash: digest(this.consumptionKey(appointmentId)),
        },
      },
      select: { id: true, type: true, response: true },
    });
    const original = materialRecord(receipt?.response);
    if (
      !receipt ||
      receipt.type !== "MOVEMENT" ||
      !original ||
      original.kind !== "APPOINTMENT_CONSUMPTION" ||
      original.appointmentId !== appointmentId ||
      original.operationId !== receipt.id
    )
      return null;
    const latest = await tx.appointmentMaterialCorrection.findFirst({
      where: { businessId, appointmentId },
      orderBy: { revision: "desc" },
      include: { operation: { select: { type: true, response: true } } },
    });
    const effective = materialRecord(
      this.revisionReceipt(original, latest, includeZero),
    );
    if (!effective)
      throw new ConflictException("Material receipt is inconsistent");
    return {
      original,
      originalId: receipt.id,
      latest,
      effective,
      operationId: latest?.operationId ?? receipt.id,
    };
  }

  private async correctionState(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: MaterialCorrectionPreviewDto,
  ) {
    const appointment = await this.consumptionAccess(
      tx,
      user,
      businessId,
      appointmentId,
      true,
    );
    if (appointment.status !== "COMPLETED")
      throw new ConflictException(
        "Only completed visits have a material correction",
      );
    const state = await this.materialReceipt(
      tx,
      businessId,
      appointmentId,
      true,
    );
    const invalid = () =>
      new ConflictException(
        "Captured material receipt changed or is inconsistent",
      );
    if (
      !state ||
      state.operationId !== dto.expectedOperationId ||
      !Array.isArray(state.effective.items) ||
      !state.effective.items.length ||
      state.effective.items.length > 50
    )
      throw invalid();
    const raw = state.effective.items.map((input) => {
      const line = materialRecord(input);
      if (
        !line ||
        typeof line.movementId !== "string" ||
        typeof line.productId !== "string" ||
        typeof line.quantity !== "string" ||
        !QUANTITY.test(line.quantity) ||
        typeof line.quantityAfter !== "string" ||
        !QUANTITY.test(line.quantityAfter) ||
        typeof line.serviceId !== "string" ||
        ![appointment.serviceId, ...appointment.additionalServiceIds].includes(
          line.serviceId,
        ) ||
        typeof line.serviceName !== "string" ||
        typeof line.productName !== "string" ||
        typeof line.sku !== "string" ||
        !(line.unit === "UNIT" || line.unit === "G" || line.unit === "ML")
      )
        throw invalid();
      const originalQuantity = line.originalQuantity ?? line.quantity;
      if (
        typeof originalQuantity !== "string" ||
        !QUANTITY.test(originalQuantity) ||
        !new Prisma.Decimal(originalQuantity).gt(0)
      )
        throw invalid();
      const unit: "UNIT" | "G" | "ML" = line.unit;
      return {
        movementId: line.movementId,
        productId: line.productId,
        serviceId: line.serviceId,
        serviceName: line.serviceName,
        productName: line.productName,
        quantity: line.quantity,
        quantityAfter: line.quantityAfter,
        originalQuantity,
        unit,
        sku: line.sku,
        brand: line.brand,
        colorCode: line.colorCode,
        packageNetQuantity: line.packageNetQuantity,
      };
    });
    const movements = await tx.inventoryMovement.findMany({
      where: { businessId, appointmentId, originalMovementId: null },
      select: {
        id: true,
        productId: true,
        direction: true,
        quantity: true,
        unitCost: true,
        costCurrency: true,
        product: {
          select: {
            id: true,
            unit: true,
            sku: true,
            brand: true,
            colorCode: true,
            packageNetQuantity: true,
            stockQuantity: true,
            revision: true,
            isActive: true,
          },
        },
      },
    });
    if (movements.length !== raw.length) throw invalid();
    const byId = new Map(movements.map((movement) => [movement.id, movement]));
    // Verify independently against the append-only signed ledger before any
    // new correction. No mutable latest receipt can invent effective usage.
    const net = new Map(movements.map((m) => [m.id, m.quantity]));
    const groups = await tx.inventoryMovement.groupBy({
      by: ["originalMovementId", "direction"],
      where: { businessId, appointmentId, originalMovementId: { not: null } },
      _sum: { quantity: true },
    });
    if (!!state.latest !== groups.length > 0) throw invalid();
    for (const group of groups) {
      const current =
        group.originalMovementId && net.get(group.originalMovementId);
      if (!current || !group._sum.quantity) throw invalid();
      net.set(
        group.originalMovementId!,
        group.direction === "IN"
          ? current.minus(group._sum.quantity)
          : current.plus(group._sum.quantity),
      );
    }
    const balances = new Map<
      string,
      { id: string; stockQuantity: string; revision: number }
    >();
    for (const line of raw) {
      const move = byId.get(line.movementId);
      if (
        !move ||
        move.direction !== "OUT" ||
        move.productId !== line.productId ||
        !move.quantity.eq(line.originalQuantity) ||
        !net.get(line.movementId)?.eq(line.quantity)
      )
        throw invalid();
      const product = move.product;
      if (
        !product.isActive ||
        product.unit !== line.unit ||
        product.sku !== line.sku ||
        (product.brand || undefined) !== line.brand ||
        (product.colorCode || undefined) !== line.colorCode ||
        (product.packageNetQuantity?.toString() ?? undefined) !==
          line.packageNetQuantity
      )
        throw new ConflictException(
          "Captured material variant is no longer available; review the original receipt",
        );
      balances.set(product.id, {
        id: product.id,
        stockQuantity: product.stockQuantity.toString(),
        revision: product.revision,
      });
    }
    const plan = planMaterialCorrection(raw, dto.items, [...balances.values()]);
    return { state, raw, byId, plan, currency: appointment.currency };
  }

  async correctionPreview(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: MaterialCorrectionPreviewDto,
  ) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const { state, plan, raw, byId, currency } = await this.correctionState(
          tx,
          user,
          businessId,
          appointmentId,
          dto,
        );
        const response = {
          businessId,
          appointmentId,
          expectedOperationId: state.operationId,
          ...plan,
        };
        // Stock authority alone never grants access to financial values.
        // Permission is checked inside the same repeatable-read transaction.
        try {
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "financial:read",
            tx,
          );
        } catch (error) {
          if (error instanceof ForbiddenException) return response;
          throw error;
        }
        if (!plan.available) return response;
        const definition = await tx.currencyDefinition.findUnique({
          where: { code: currency },
          select: { minorUnit: true },
        });
        const minorUnit =
          definition?.minorUnit ??
          (Intl.supportedValuesOf("currency").includes(currency)
            ? new Intl.NumberFormat("en", {
                style: "currency",
                currency,
              }).resolvedOptions().maximumFractionDigits
            : null) ??
          null;
        return {
          ...response,
          costPreview: materialCostPreview(
            currency,
            minorUnit,
            raw.map((line) => {
              const original = byId.get(line.movementId)!;
              return {
                movementId: line.movementId,
                productId: line.productId,
                quantity: line.quantity,
                unitCost: original.unitCost?.toFixed() ?? null,
                costCurrency: original.costCurrency,
              };
            }),
            plan.lines,
          ),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async confirmCorrection(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: ConfirmMaterialCorrectionDto,
  ) {
    this.enabled();
    const payload = {
      expectedOperationId: dto.expectedOperationId,
      reason: dto.reason.trim(),
      items: dto.items
        .map((line) => ({
          movementId: line.movementId,
          quantity: new Prisma.Decimal(line.quantity).toString(),
        }))
        .sort((a, b) => a.movementId.localeCompare(b.movementId, "en")),
      expectedProducts: dto.expectedProducts
        .map((row) => ({
          productId: row.productId,
          expectedRevision: row.expectedRevision,
        }))
        .sort((a, b) => a.productId.localeCompare(b.productId, "en")),
    };
    if (
      !payload.reason ||
      new Set(payload.expectedProducts.map((row) => row.productId)).size !==
        payload.expectedProducts.length
    )
      throw new BadRequestException(
        "Correction reason and unique stock revisions required",
      );
    // One successor per predecessor. An exact retry returns its original
    // response; a different request or stale predecessor is a conflict.
    return this.operation(
      user,
      businessId,
      `appointment-material-correction\0${appointmentId}\0${payload.expectedOperationId}`,
      "MOVEMENT",
      payload,
      async (tx, operationId) => {
        const { state, raw, byId, plan } = await this.correctionState(
          tx,
          user,
          businessId,
          appointmentId,
          payload,
        );
        const steps = correctionMovementOrder(plan);
        if (!steps || !plan.available)
          throw new ConflictException(
            "Correction would exceed available stock bounds",
          );
        if (
          plan.products.length !== payload.expectedProducts.length ||
          plan.products.some(
            (product, i) =>
              product.productId !== payload.expectedProducts[i]?.productId ||
              product.expectedRevision !==
                payload.expectedProducts[i]?.expectedRevision ||
              product.expectedRevision >= 2147483647,
          )
        )
          throw new ConflictException(
            "Stock changed; reload the correction preview",
          );
        const revision = (state.latest?.revision ?? 0) + 1;
        if (revision > 2147483647)
          throw new ConflictException("Material correction revision limit");
        const createdAt = new Date();
        await tx.appointmentMaterialCorrection.create({
          data: {
            businessId,
            appointmentId,
            operationId,
            previousOperationId: state.operationId,
            revision,
            createdAt,
          },
        });
        // CAS in stable product order. All stock writes, child movements and the
        // new receipt commit together; no financial ledger or StaffEarning write.
        for (const product of plan.products) {
          const changed = await tx.catalogProduct.updateMany({
            where: {
              businessId,
              id: product.productId,
              revision: product.expectedRevision,
              isActive: true,
              stockQuantity: new Prisma.Decimal(product.stockBefore),
            },
            data: {
              stockQuantity: new Prisma.Decimal(product.stockAfter),
              revision: { increment: 1 },
            },
          });
          if (changed.count !== 1)
            throw new ConflictException(
              "Stock changed; reload the correction preview",
            );
        }
        const lines: Prisma.InputJsonValue[] = [];
        const items = new Map(
          raw.map((line) => [
            line.movementId,
            {
              movementId: line.movementId,
              quantity: line.quantity,
              quantityAfter: line.quantityAfter,
            },
          ]),
        );
        for (const step of steps) {
          const original = byId.get(step.movementId)!;
          const label = raw.find(
            (line) => line.movementId === step.movementId,
          )!;
          const child = await tx.inventoryOperation.create({
            data: {
              businessId,
              actorId: user.id,
              type: "MOVEMENT",
              keyHash: digest(
                `appointment-material-correction-line\0${operationId}\0${step.movementId}`,
              ),
              requestHash: digest(JSON.stringify([operationId, step])),
              response: {},
            },
          });
          // Both increases and decreases use the ORIGINAL application cost,
          // including null/unknown cost. Never substitute today's catalogue cost.
          const movement = await tx.inventoryMovement.create({
            data: {
              businessId,
              appointmentId,
              productId: step.productId,
              operationId: child.id,
              originalMovementId: original.id,
              correctionOperationId: operationId,
              direction: step.direction,
              quantity: new Prisma.Decimal(step.difference),
              quantityAfter: new Prisma.Decimal(step.stockAfter),
              unitCost: original.unitCost,
              costCurrency: original.costCurrency,
              reason: payload.reason,
              createdAt,
            },
          });
          const snapshot = { ...step, correctionMovementId: movement.id };
          lines.push(snapshot);
          items.set(step.movementId, {
            movementId: step.movementId,
            quantity: step.after,
            quantityAfter: step.stockAfter,
          });
          await tx.inventoryOperation.update({
            where: { id: child.id },
            data: {
              response: {
                kind: "APPOINTMENT_MATERIAL_CORRECTION",
                appointmentId,
                correctionOperationId: operationId,
                originalMovementId: step.movementId,
                movementId: movement.id,
                serviceId: label.serviceId,
                serviceName: label.serviceName,
                productId: label.productId,
                productName: label.productName,
                sku: label.sku,
                unit: label.unit,
                ...(typeof label.brand === "string"
                  ? { brand: label.brand }
                  : {}),
                ...(typeof label.colorCode === "string"
                  ? { colorCode: label.colorCode }
                  : {}),
                before: step.before,
                after: step.after,
                difference: step.difference,
                direction: step.direction,
              },
            },
          });
        }
        return {
          kind: "APPOINTMENT_CONSUMPTION_CORRECTION",
          businessId,
          appointmentId,
          operationId,
          originalOperationId: state.originalId,
          previousOperationId: state.operationId,
          revision,
          createdAt: createdAt.toISOString(),
          reason: payload.reason,
          items: [...items.values()],
          lines,
          products: plan.products,
        };
      },
      async (tx) => {
        await this.consumptionAccess(tx, user, businessId, appointmentId, true);
      },
    );
  }

  async correctionHistory(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    before?: string,
  ) {
    this.enabled();
    if (
      before !== undefined &&
      (typeof before !== "string" ||
        !/^[1-9]\d{0,9}$/.test(before) ||
        Number(before) > 2147483647)
    )
      throw new BadRequestException("Invalid correction history cursor");
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const appointment = await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          false,
        );
        const state = await this.materialReceipt(
          tx,
          businessId,
          appointmentId,
          true,
        );
        if (!state) throw new NotFoundException("Material receipt not found");
        const rows = await tx.appointmentMaterialCorrection.findMany({
          where: {
            businessId,
            appointmentId,
            ...(before ? { revision: { lt: Number(before) } } : {}),
          },
          orderBy: { revision: "desc" },
          take: 11,
          include: {
            operation: {
              select: { actorId: true, response: true, type: true },
            },
          },
        });
        const history = rows.slice(0, 10).map((row) => {
          // Reconcile the revision metadata even on older historical pages.
          this.revisionReceipt(state.original, row, true);
          const response = materialRecord(row.operation.response)!;
          return {
            revision: row.revision,
            operationId: row.operationId,
            previousOperationId: row.previousOperationId,
            createdAt: row.createdAt,
            actorId: row.operation.actorId,
            reason: response.reason,
            lines: response.lines,
          };
        });
        return {
          businessId,
          appointmentId,
          currency: appointment.currency,
          originalOperationId: state.originalId,
          expectedOperationId: state.operationId,
          revision: state.latest?.revision ?? 0,
          items: state.effective.items,
          history,
          nextBefore: rows.length > 10 ? String(rows[9]!.revision) : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  private consumptionPayload(
    appointmentId: string,
    dto: AppointmentConsumptionDto,
  ) {
    if (
      dto.expectedProducts !== undefined &&
      !Array.isArray(dto.expectedProducts)
    )
      throw new BadRequestException("Invalid material preview revisions");
    const payload = {
      kind: "APPOINTMENT_CONSUMPTION",
      appointmentId,
      ...(dto.noMaterials === true ? { noMaterials: true } : {}),
      reason: dto.reason.trim(),
      ...(dto.expectedProducts === undefined
        ? {}
        : {
            expectedProducts: [...dto.expectedProducts].sort((a, b) =>
              a.productId.localeCompare(b.productId, "en"),
            ),
          }),
      items: dto.items
        .map((item) => ({
          productId: item.productId,
          ...(item.serviceId !== undefined
            ? { serviceId: item.serviceId }
            : {}),
          quantity: new Prisma.Decimal(item.quantity).toString(),
        }))
        .sort(
          (a, b) =>
            a.productId.localeCompare(b.productId, "en") ||
            (a.serviceId ?? "").localeCompare(b.serviceId ?? "", "en"),
        ),
    };
    if (
      !payload.reason ||
      (dto.noMaterials === true) !== (payload.items.length === 0) ||
      new Set(
        payload.items.map((item) =>
          JSON.stringify([item.productId, item.serviceId]),
        ),
      ).size !== payload.items.length
    )
      throw new BadRequestException(
        "Reason required; use each product only once per service",
      );
    if (payload.expectedProducts !== undefined) {
      const ids = new Set(payload.items.map((item) => item.productId));
      if (
        payload.expectedProducts.length !== ids.size ||
        new Set(payload.expectedProducts.map((item) => item.productId)).size !==
          ids.size ||
        payload.expectedProducts.some((item) => !ids.has(item.productId))
      )
        throw new BadRequestException("Material preview product scope changed");
    }
    return payload;
  }

  // This is a read-only snapshot. Stock and cost revisions are checked by the
  // original atomic consume transaction when a new client confirms the preview.
  async consumptionPreview(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: AppointmentConsumptionDto,
    operator = false,
  ) {
    this.enabled();
    if (dto.expectedProducts !== undefined || dto.noMaterials === true)
      throw new BadRequestException("Preview requires material lines");
    const payload = this.consumptionPayload(appointmentId, dto);
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const appointment = await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          true,
          operator,
        );
        if (
          appointment.status !== "COMPLETED" ||
          (await tx.inventoryOperation.findUnique({
            where: {
              businessId_keyHash: {
                businessId,
                keyHash: digest(this.consumptionKey(appointmentId)),
              },
            },
            select: { id: true },
          }))
        )
          throw new ConflictException(
            "Appointment cannot record another material receipt",
          );
        const services = new Set([appointment.serviceId]);
        for (const service of await tx.service.findMany({
          where: { businessId, id: { in: appointment.additionalServiceIds } },
          select: { id: true },
        }))
          services.add(service.id);
        const seen = new Set<string>();
        const ids = [...new Set(payload.items.map((line) => line.productId))];
        const products = await tx.catalogProduct.findMany({
          where: { businessId, id: { in: ids }, isActive: true },
          select: {
            id: true,
            name: true,
            sku: true,
            brand: true,
            colorCode: true,
            modelName: true,
            seriesName: true,
            lengthCm: true,
            packageNetQuantity: true,
            unit: true,
            stockQuantity: true,
            revision: true,
            unitCost: true,
            costCurrency: true,
          },
        });
        const byId = new Map(products.map((product) => [product.id, product]));
        const totals = new Map<string, Prisma.Decimal>();
        const lines = payload.items.map((item, index) => {
          const serviceId = item.serviceId ?? appointment.serviceId;
          const key = JSON.stringify([serviceId, item.productId]);
          if (
            (appointment.additionalServiceIds.length > 0 && !item.serviceId) ||
            !services.has(serviceId) ||
            seen.has(key)
          )
            throw new BadRequestException(
              "Each material must identify a unique product and booked service",
            );
          seen.add(key);
          const product = byId.get(item.productId);
          if (!product) throw new NotFoundException("Active product not found");
          const quantity = this.quantity(item.quantity, product.unit);
          if (!quantity.gt(0))
            throw new BadRequestException("Material quantity must be positive");
          totals.set(
            product.id,
            (totals.get(product.id) ?? new Prisma.Decimal(0)).plus(quantity),
          );
          return {
            movementId: String(index),
            productId: product.id,
            quantity: "0",
            unitCost: product.unitCost?.toFixed() ?? null,
            costCurrency: product.costCurrency,
            after: quantity.toString(),
          };
        });
        const balances = ids.map((id) => {
          const product = byId.get(id)!;
          const quantity = totals.get(id)!;
          const after = product.stockQuantity.minus(quantity);
          if (after.lt(0))
            throw new ConflictException(
              "Insufficient stock; no materials were recorded",
            );
          return {
            productId: id,
            productName: product.name,
            sku: product.sku,
            brand: product.brand,
            colorCode: product.colorCode,
            modelName: product.modelName,
            seriesName: product.seriesName,
            lengthCm: product.lengthCm,
            packageNetQuantity: product.packageNetQuantity?.toString() ?? null,
            unit: product.unit,
            quantity: quantity.toString(),
            stockBefore: product.stockQuantity.toString(),
            stockAfter: after.toString(),
            expectedRevision: product.revision,
          };
        });
        const response = { businessId, appointmentId, products: balances };
        // A ticket desk grant authorizes this stock-only snapshot. It never
        // exposes cost, even if the same account holds a different role.
        if (operator) return response;
        try {
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "financial:read",
            tx,
          );
        } catch (error) {
          if (error instanceof ForbiddenException) return response;
          throw error;
        }
        const currency = appointment.currency;
        const definition = await tx.currencyDefinition.findUnique({
          where: { code: currency },
          select: { minorUnit: true },
        });
        const minorUnit =
          definition?.minorUnit ??
          (Intl.supportedValuesOf("currency").includes(currency)
            ? new Intl.NumberFormat("en", {
                style: "currency",
                currency,
              }).resolvedOptions().maximumFractionDigits
            : null) ??
          null;
        const cost = materialCostPreview(
          currency,
          minorUnit,
          lines,
          lines.map(({ movementId, after }) => ({ movementId, after })),
        );
        return {
          ...response,
          costPreview:
            cost.status === "AVAILABLE"
              ? {
                  status: "AVAILABLE" as const,
                  currency: cost.currency,
                  minorUnit: cost.minorUnit,
                  products: cost.products.map(({ productId, afterMinor }) => ({
                    productId,
                    costMinor: afterMinor,
                  })),
                  totalMinor: cost.afterMinor,
                }
              : cost,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async consume(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: AppointmentConsumptionDto,
    operator = false,
  ) {
    this.enabled();
    if (!operator) await this.access(user, businessId, true);
    const payload = this.consumptionPayload(appointmentId, dto);
    return this.operation(
      user,
      businessId,
      this.consumptionKey(appointmentId),
      "MOVEMENT",
      payload,
      async (tx, parentOperationId) => {
        const appointment = await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          true,
          operator,
        );
        if (appointment.status !== "COMPLETED")
          throw new ConflictException(
            "Only completed appointments can record material use",
          );
        const additional = appointment.additionalServiceIds;
        const names = new Map([
          [appointment.serviceId, appointment.service.name],
        ]);
        if (additional.length && payload.items.length) {
          for (const service of await tx.service.findMany({
            where: { businessId, id: { in: additional } },
            select: { id: true, name: true },
          }))
            names.set(service.id, service.name);
        }
        const seen = new Set<string>();
        for (const item of payload.items) {
          const id = item.serviceId ?? appointment.serviceId;
          const key = JSON.stringify([id, item.productId]);
          if (
            (additional.length && !item.serviceId) ||
            !names.has(id) ||
            seen.has(key)
          ) {
            throw new BadRequestException(
              "Each material must identify a unique product and booked service",
            );
          }
          seen.add(key);
        }
        if (payload.expectedProducts !== undefined) {
          const current = await tx.catalogProduct.findMany({
            where: {
              businessId,
              isActive: true,
              id: {
                in: payload.expectedProducts.map(
                  (product) => product.productId,
                ),
              },
            },
            select: { id: true, revision: true },
          });
          if (
            current.length !== payload.expectedProducts.length ||
            payload.expectedProducts.some(
              (expected) =>
                !current.some(
                  (product) =>
                    product.id === expected.productId &&
                    product.revision === expected.expectedRevision,
                ),
            )
          )
            throw new ConflictException(
              "Material preview changed; reload before confirming",
            );
        }
        const items: Prisma.InputJsonValue[] = [];
        const createdAt = new Date().toISOString();
        for (const item of payload.items) {
          const product = await tx.catalogProduct.findFirst({
            where: { id: item.productId, businessId, isActive: true },
          });
          if (!product) throw new NotFoundException("Active product not found");
          const quantity = this.quantity(item.quantity, product.unit);
          if (!quantity.gt(0))
            throw new BadRequestException("Material quantity must be positive");
          const after = product.stockQuantity.minus(quantity);
          if (after.lt(0))
            throw new ConflictException(
              "Insufficient stock; no materials were recorded",
            );
          const changed = await tx.catalogProduct.updateMany({
            where: { id: product.id, businessId, revision: product.revision },
            data: { stockQuantity: after, revision: { increment: 1 } },
          });
          if (changed.count !== 1)
            throw new ConflictException(
              "Stock changed; reload before confirming",
            );
          // Preserve the existing one-operation/one-movement schema. Child
          // operations and the parent receipt commit in the SAME transaction.
          const child = await tx.inventoryOperation.create({
            data: {
              businessId,
              actorId: user.id,
              type: "MOVEMENT",
              keyHash: digest(
                `appointment-material\0${appointmentId}\0${product.id}` +
                  (item.serviceId ? "\0" + item.serviceId : ""),
              ),
              requestHash: digest(JSON.stringify([parentOperationId, item])),
              response: {},
            },
          });
          const movement = await tx.inventoryMovement.create({
            data: {
              businessId,
              productId: product.id,
              operationId: child.id,
              direction: "OUT",
              appointmentId,
              unitCost: product.unitCost,
              costCurrency: product.costCurrency,
              quantity,
              quantityAfter: after,
              reason: payload.reason,
            },
          });
          const serviceId = item.serviceId ?? appointment.serviceId;
          const line = {
            serviceId,
            serviceName: names.get(serviceId)!,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            ...(product.brand ? { brand: product.brand } : {}),
            ...(product.colorCode ? { colorCode: product.colorCode } : {}),
            ...(product.packageNetQuantity
              ? { packageNetQuantity: product.packageNetQuantity.toString() }
              : {}),
            unit: product.unit,
            quantity: quantity.toString(),
            quantityAfter: after.toString(),
            movementId: movement.id,
          };
          items.push(line);
          await tx.inventoryOperation.update({
            where: { id: child.id },
            data: {
              response: {
                kind: "APPOINTMENT_MATERIAL",
                ...line,
                appointmentId,
                parentOperationId,
              },
            },
          });
        }
        return {
          kind: "APPOINTMENT_CONSUMPTION",
          appointmentId,
          serviceId: appointment.serviceId,
          serviceName: appointment.service.name,
          ...(appointment.staff
            ? { staffName: appointment.staff.displayName }
            : {}),
          ...(dto.noMaterials === true ? { noMaterials: true } : {}),
          operationId: parentOperationId,
          reason: payload.reason,
          createdAt,
          items,
        };
      },
      async (tx) => {
        await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          true,
          operator,
        );
      },
    );
  }
  async customerFormulas(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    after?: string,
  ) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        // A customer-readable CRM role alone never opens inventory data.
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "customer:read",
          tx,
        );
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "inventory:read",
          tx,
        );
        const customer = await tx.businessCustomer.findFirst({
          where: {
            id: customerId,
            businessId,
            archivedAt: null,
            mergedIntoId: null,
          },
          select: { id: true },
        });
        if (!customer) throw new NotFoundException("Customer not found");
        return {
          businessId,
          customerId,
          ...(await this.formulaVisits(tx, businessId, customerId, after)),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  private async formulaVisits(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
    after?: string,
    before?: Date,
  ) {
    const scope = {
      businessId,
      businessCustomerId: customerId,
      ...(before ? { startsAt: { lt: before } } : {}),
    };
    const anchor = after
      ? await tx.appointment.findFirst({
          where: { ...scope, id: after },
          select: { id: true, startsAt: true },
        })
      : null;
    if (after && !anchor) throw new NotFoundException("Formula page not found");
    const visits = await tx.appointment.findMany({
      where: {
        ...scope,
        ticket: { isNot: null },
        materialMovements: { some: { direction: "OUT" } },
        ...(anchor
          ? {
              OR: [
                { startsAt: { lt: anchor.startsAt } },
                { startsAt: anchor.startsAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        startsAt: true,
        status: true,
        materialCorrections: {
          take: 1,
          orderBy: { revision: "desc" },
          include: { operation: { select: { type: true, response: true } } },
        },
      },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: 21,
    });
    const page = visits.slice(0, 20);
    const keys = new Map(
      page.map((visit) => [digest(this.consumptionKey(visit.id)), visit]),
    );
    const receipts = await tx.inventoryOperation.findMany({
      where: {
        businessId,
        type: "MOVEMENT",
        keyHash: { in: [...keys.keys()] },
      },
      select: { keyHash: true, response: true },
    });
    const byVisit = new Map(
      receipts.map((receipt) => [
        keys.get(receipt.keyHash)?.id,
        receipt.response,
      ]),
    );
    const items = page.flatMap((visit) => {
      const formula = capturedFormulas(
        this.revisionReceipt(
          byVisit.get(visit.id),
          visit.materialCorrections[0],
          true,
        ),
        visit.id,
      );
      return formula
        ? [{ ...formula, startsAt: visit.startsAt, status: visit.status }]
        : [];
    });
    return { items, nextCursor: visits.length > 20 ? page[19]!.id : null };
  }
  async appointmentFormulas(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    operator = false,
    after?: string,
  ) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const target = await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          true,
          operator,
        );
        if (target.status !== "COMPLETED")
          throw new ConflictException("Visit is not completed");
        if (!target.businessCustomerId)
          return { businessId, appointmentId, items: [], nextCursor: null };
        const page = await this.formulaVisits(
          tx,
          businessId,
          target.businessCustomerId,
          after,
          target.startsAt,
        );
        const services = new Set([
          target.serviceId,
          ...target.additionalServiceIds,
        ]);
        // A desk operator can only see matching earlier services for this
        // particular adisyon, never arbitrary customers or their full history.
        return {
          businessId,
          appointmentId,
          items: page.items
            .filter((visit) => visit.status === "COMPLETED")
            .map((visit) => ({
              ...visit,
              services: visit.services
                .filter((group) => services.has(group.serviceId))
                .map((group) => ({
                  ...group,
                  items: group.items.filter(
                    (line) => Number(line.quantity) > 0,
                  ),
                }))
                .filter((group) => group.items.some((line) => line.colorCode)),
            }))
            .filter((visit) => visit.services.length > 0),
          nextCursor: page.nextCursor,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async formulaDraft(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    sourceId: string,
    serviceId: string,
    operator = false,
  ) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const target = await this.consumptionAccess(
          tx,
          user,
          businessId,
          appointmentId,
          true,
          operator,
        );
        if (
          target.status !== "COMPLETED" ||
          !target.businessCustomerId ||
          ![target.serviceId, ...target.additionalServiceIds].includes(
            serviceId,
          )
        )
          throw new ConflictException("Formula does not match this visit");
        const prior = await tx.inventoryOperation.findUnique({
          where: {
            businessId_keyHash: {
              businessId,
              keyHash: digest(this.consumptionKey(appointmentId)),
            },
          },
          select: { id: true },
        });
        if (prior) throw new ConflictException("Materials already recorded");
        const source = await tx.appointment.findFirst({
          where: {
            id: sourceId,
            businessId,
            businessCustomerId: target.businessCustomerId,
            status: "COMPLETED",
            ticket: { isNot: null },
            startsAt: { lt: target.startsAt },
          },
          select: { id: true },
        });
        if (!source) throw new NotFoundException("Formula visit not found");
        const receipt = await this.materialReceipt(
          tx,
          businessId,
          source.id,
          true,
        );
        const formula = capturedFormulas(receipt?.effective, source.id);
        const group = formula?.services.find(
          (row) => row.serviceId === serviceId,
        );
        const positive =
          group?.items.filter((line) => Number(line.quantity) > 0) ?? [];
        if (!positive.some((line) => line.colorCode))
          throw new NotFoundException("Formula not found");
        const products = await tx.catalogProduct.findMany({
          where: {
            businessId,
            isActive: true,
            id: { in: positive.map((line) => line.productId) },
          },
          select: {
            businessId: true,
            id: true,
            name: true,
            sku: true,
            brand: true,
            colorCode: true,
            modelName: true,
            seriesName: true,
            lengthCm: true,
            packageNetQuantity: true,
            unit: true,
            isActive: true,
            stockQuantity: true,
            ...(!operator ? { lowStockThreshold: true } : {}),
          },
        });
        const items = positive.map((line) => {
          const product = products.find((p) => p.id === line.productId);
          if (
            !product ||
            product.sku !== line.sku ||
            product.unit !== line.unit ||
            (product.brand || undefined) !== line.brand ||
            (product.colorCode || undefined) !== line.colorCode
          )
            throw new ConflictException(
              "A formula variant has changed or is unavailable; select products manually",
            );
          return { product, quantity: line.quantity };
        });
        // Read-only: the new confirmed material operation will check current stock
        // and take its own current cost snapshot. Never reuse the old cost.
        return {
          businessId,
          appointmentId,
          sourceAppointmentId: sourceId,
          serviceId,
          items,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async myReceipts(
    user: AuthenticatedUser,
    businessId: string,
    after?: string,
  ) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "inventory:manage",
          tx,
        );
        return stockReceipts(tx, businessId, user.id, after);
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async recentMovements(user: AuthenticatedUser, businessId: string) {
    this.enabled();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "inventory:read",
          tx,
        );
        const rows = await tx.inventoryMovement.findMany({
          where: { businessId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 10,
          select: {
            id: true,
            businessId: true,
            productId: true,
            direction: true,
            quantity: true,
            quantityAfter: true,
            reason: true,
            createdAt: true,
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                unit: true,
                colorCode: true,
              },
            },
            operation: { select: { actorId: true, response: true } },
          },
        });
        return {
          businessId,
          items: rows.map(({ product, operation, ...movement }) => {
            const snapshot = operation.response;
            const captured =
              snapshot &&
              typeof snapshot === "object" &&
              !Array.isArray(snapshot) &&
              (snapshot.kind === "APPOINTMENT_MATERIAL" ||
                snapshot.kind === "APPOINTMENT_MATERIAL_CORRECTION") &&
              snapshot.productId === product.id &&
              typeof snapshot.productName === "string" &&
              typeof snapshot.sku === "string" &&
              snapshot.unit === product.unit &&
              (snapshot.colorCode == null ||
                typeof snapshot.colorCode === "string")
                ? {
                    id: product.id,
                    name: snapshot.productName,
                    sku: snapshot.sku,
                    unit: product.unit,
                    colorCode:
                      typeof snapshot.colorCode === "string"
                        ? snapshot.colorCode
                        : null,
                  }
                : null;
            return {
              ...movement,
              product: captured ?? product,
              labelSource: captured ? "CAPTURED" : "CATALOG",
              actorId: operation.actorId,
              quantityBefore: (movement.direction === "IN"
                ? movement.quantityAfter.minus(movement.quantity)
                : movement.quantityAfter.plus(movement.quantity)
              ).toString(),
            };
          }),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async history(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
  ) {
    return this.loadHistory(user, businessId, productId, 100);
  }

  async historyPage(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    after?: string,
  ) {
    const rows = await this.loadHistory(user, businessId, productId, 51, after);
    const items = rows.slice(0, 50);
    return { items, nextCursor: rows.length > 50 ? items.at(-1)!.id : null };
  }

  private async loadHistory(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    take: number,
    after?: string,
  ) {
    await this.access(user, businessId);
    if (
      !(await this.db.catalogProduct.findFirst({
        where: { id: productId, businessId },
        select: { id: true },
      }))
    )
      throw new NotFoundException("Product not found");
    const scope = { businessId, productId };
    const anchor = after
      ? await this.db.inventoryMovement.findFirst({
          where: { ...scope, id: after },
          select: { id: true, createdAt: true },
        })
      : null;
    if (after && !anchor)
      throw new NotFoundException("Movement cursor not found");
    const movements = await this.db.inventoryMovement.findMany({
      where: {
        ...scope,
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        businessId: true,
        productId: true,
        direction: true,
        quantity: true,
        quantityAfter: true,
        reason: true,
        createdAt: true,
        operation: { select: { type: true, response: true, actorId: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
    });
    return movements.map(({ operation, ...movement }) => {
      const snapshot = operation.response as Record<
        string,
        Prisma.JsonValue
      > | null;
      const conversion = snapshot?.packaging;
      const packageSnapshot =
        conversion &&
        typeof conversion === "object" &&
        !Array.isArray(conversion) &&
        typeof conversion.netQuantity === "string" &&
        typeof conversion.wholePackages === "string" &&
        typeof conversion.looseQuantity === "string"
          ? {
              netQuantity: conversion.netQuantity,
              wholePackages: conversion.wholePackages,
              looseQuantity: conversion.looseQuantity,
            }
          : undefined;
      return {
        ...movement,
        actorId: operation.actorId,
        quantityBefore: (movement.direction === "IN"
          ? movement.quantityAfter.minus(movement.quantity)
          : movement.quantityAfter.plus(movement.quantity)
        ).toString(),
        ...(packageSnapshot ? { packaging: packageSnapshot } : {}),
        ...(snapshot?.kind === "B2B_PURCHASE_RECEIPT" &&
        typeof snapshot.purchaseQuoteId === "string"
          ? { purchaseQuoteId: snapshot.purchaseQuoteId }
          : {}),
        ...(operation.type === "MOVEMENT" &&
        (snapshot?.kind === "APPOINTMENT_MATERIAL" ||
          snapshot?.kind === "APPOINTMENT_MATERIAL_CORRECTION") &&
        snapshot &&
        typeof snapshot.appointmentId === "string" &&
        typeof snapshot.serviceName === "string"
          ? {
              appointmentId: snapshot.appointmentId,
              serviceName: snapshot.serviceName,
            }
          : {}),
      };
    });
  }
}
