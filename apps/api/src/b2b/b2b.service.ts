/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import type { PrismaService } from "../database/prisma.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { InventoryService } from "../inventory/inventory.service.js";
import type { PurchaseDeliveryDto } from "../inventory/inventory.dto.js";
import { inventoryEnabled } from "../inventory/inventory-policy.js";
import { b2bVariantKey } from "@beauty-platform/types";
import {
  assertB2BStockVariant,
  b2bVariantSelect,
  captureB2BVariant,
  knownB2BVariantWhere,
} from "./b2b-variant.js";
import type {
  B2BPageDto,
  B2BCatalogPageDto,
  QuotePageDto,
  QuoteReplyDto,
  QuoteRequestDto,
  RecordPurchaseDto,
  SupplierProfileDto,
} from "./b2b.dto.js";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const supplierWhere = {
  isPublic: true,
  status: "ACTIVE" as const,
  supplierProfile: { isListed: true },
};
const productMatch = (query: string): Prisma.CatalogProductWhereInput => {
  const literal = query.replace(/[\\%_]/g, (ch) => "\\" + ch);
  return {
    OR: [
      { sku: { equals: query, mode: "insensitive" } },
      { name: { contains: literal, mode: "insensitive" } },
      { brand: { contains: literal, mode: "insensitive" } },
      { colorCode: { contains: literal, mode: "insensitive" } },
      { modelName: { contains: literal, mode: "insensitive" } },
      { seriesName: { contains: literal, mode: "insensitive" } },
      { lengthCm: { contains: literal, mode: "insensitive" } },
    ],
  };
};
const quoteSelect = {
  id: true,
  buyerBusinessId: true,
  supplierBusinessId: true,
  productId: true,
  productName: true,
  sku: true,
  unit: true,
  variantSnapshot: true,
  quantity: true,
  buyerNote: true,
  supplierNote: true,
  status: true,
  quotedUnitPrice: true,
  currency: true,
  revision: true,
  createdAt: true,
  updatedAt: true,
  buyer: { select: { name: true } },
  supplier: { select: { name: true } },
} as const;
const buyerQuoteSelect = {
  ...quoteSelect,
  stockProductId: true,
  orderRecordedAt: true,
  receivedQuantity: true,
} as const;
@Injectable()
export class B2BService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly inventory: InventoryService,
  ) {}
  private async access(
    user: AuthenticatedUser,
    businessId: string,
    write = false,
  ) {
    if (process.env.MVP_B2B_ENABLED !== "true" || !inventoryEnabled())
      throw new ServiceUnavailableException("B2B_DISABLED");
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      write ? "b2b:manage" : "b2b:read",
    );
  }
  private auditQuote(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    status: "REQUESTED" | "QUOTED" | "DECLINED" | "CANCELLED",
  ) {
    return tx.auditLog.create({
      data: {
        businessId,
        actorId: user.id,
        actorType: "USER",
        action: `B2B_QUOTE_${status}`,
        resourceType: "B2BQuoteRequest",
        resourceId: quoteId,
        result: "SUCCEEDED",
      },
    });
  }

  async profile(user: AuthenticatedUser, businessId: string) {
    await this.access(user, businessId);
    return this.db.supplierProfile.findUnique({ where: { businessId } });
  }
  async saveProfile(
    user: AuthenticatedUser,
    businessId: string,
    dto: SupplierProfileDto,
  ) {
    await this.access(user, businessId, true);
    if (dto.expectedRevision === null)
      throw new BadRequestException("Supplier revision cannot be null");
    if (
      dto.isListed &&
      !(await this.db.business.findFirst({
        where: { id: businessId, isPublic: true, status: "ACTIVE" },
        select: { id: true },
      }))
    )
      throw new BadRequestException("Publish an active business profile first");
    const { expectedRevision, ...data } = dto;
    const prior = await this.db.supplierProfile.findUnique({
      where: { businessId },
    });
    if (!prior) {
      if (expectedRevision !== undefined)
        throw new ConflictException("Supplier profile changed; reload");
      try {
        return await this.db.supplierProfile.create({
          data: { ...data, businessId },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          throw new ConflictException("Supplier profile changed; reload");
        throw error;
      }
    }
    if (expectedRevision === undefined)
      throw new ConflictException("Supplier revision is required");
    const updated = await this.db.supplierProfile.updateMany({
      where: { businessId, revision: expectedRevision },
      data: { ...data, revision: { increment: 1 } },
    });
    if (updated.count !== 1)
      throw new ConflictException("Supplier profile changed; reload");
    return { businessId };
  }
  async suppliers(
    user: AuthenticatedUser,
    businessId: string,
    page: B2BCatalogPageDto,
  ) {
    await this.access(user, businessId);
    const rows = await this.db.business.findMany({
      where: {
        ...supplierWhere,
        NOT: { id: businessId },
        ...(page.productQuery?.trim() || page.productUnit
          ? {
              catalogProducts: {
                some: {
                  isActive: true,
                  b2bAvailable: true,
                  ...(page.productUnit ? { unit: page.productUnit } : {}),
                  ...(page.productQuery?.trim()
                    ? productMatch(page.productQuery.trim())
                    : {}),
                },
              },
            }
          : {}),
        ...(page.after ? { id: { gt: page.after } } : {}),
        ...(page.query?.trim()
          ? { name: { contains: page.query.trim(), mode: "insensitive" } }
          : {}),
      },
      select: {
        id: true,
        name: true,
        isVerified: true,
        supplierProfile: { select: { kind: true, description: true } },
      },
      orderBy: { id: "asc" },
      take: 51,
    });
    return {
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49].id : null,
    };
  }
  async products(
    user: AuthenticatedUser,
    businessId: string,
    supplierId: string,
    page: B2BCatalogPageDto,
  ) {
    await this.access(user, businessId);
    if (
      supplierId === businessId ||
      !(await this.db.business.findFirst({
        where: { id: supplierId, ...supplierWhere },
        select: { id: true },
      }))
    )
      throw new NotFoundException("Supplier not available");
    const rows = await this.db.catalogProduct.findMany({
      where: {
        businessId: supplierId,
        isActive: true,
        b2bAvailable: true,
        ...(page.productUnit ? { unit: page.productUnit } : {}),
        ...(page.productQuery?.trim()
          ? productMatch(page.productQuery.trim())
          : {}),
        ...(page.after ? { id: { gt: page.after } } : {}),
      },
      select: {
        id: true,
        name: true,
        ...b2bVariantSelect,
        sku: true,
        b2bThumbnail: true,
        description: true,
        price: true,
        currency: true,
        unit: true,
      },
      orderBy: { id: "asc" },
      take: 51,
    });
    return {
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49]!.id : null,
    };
  }
  async requestQuote(
    user: AuthenticatedUser,
    businessId: string,
    dto: QuoteRequestDto,
  ) {
    await this.access(user, businessId, true);
    if (dto.supplierBusinessId === businessId)
      throw new BadRequestException("A business cannot request its own quote");
    const quantity = new Prisma.Decimal(dto.quantity);
    if (!quantity.gt(0))
      throw new BadRequestException("Positive quantity required");
    const keyHash = digest(dto.idempotencyKey),
      requestHash = digest(
        JSON.stringify([
          user.id,
          dto.supplierBusinessId,
          dto.productId,
          quantity.toString(),
          dto.note.trim(),
          ...(dto.expectedVariant === undefined ? [] : [dto.expectedVariant]),
        ]),
      );
    for (let attempt = 0; attempt < 5; attempt++)
      try {
        return await this.db.$transaction(
          async (tx: Prisma.TransactionClient) => {
            const prior = await tx.b2BQuoteRequest.findUnique({
              where: {
                buyerBusinessId_keyHash: {
                  buyerBusinessId: businessId,
                  keyHash,
                },
              },
              select: { ...quoteSelect, requestHash: true },
            });
            if (prior) {
              const { requestHash: storedHash, ...quote } = prior;
              if (storedHash !== requestHash)
                throw new ConflictException(
                  "Quote key reused with different input",
                );
              return quote;
            }
            const product = await tx.catalogProduct.findFirst({
              where: {
                id: dto.productId,
                businessId: dto.supplierBusinessId,
                isActive: true,
                b2bAvailable: true,
                business: supplierWhere,
              },
            });
            if (!product)
              throw new NotFoundException("Supplier product not available");
            if (product.unit === "UNIT" && !quantity.isInteger())
              throw new BadRequestException("Whole unit quantity required");
            const variantSnapshot = captureB2BVariant(product);
            if (
              dto.expectedVariant !== undefined &&
              b2bVariantKey({
                ...variantSnapshot,
                sku: product.sku,
                unit: product.unit,
              }) !== dto.expectedVariant
            )
              throw new ConflictException(
                "Supplier product variant changed; reload before requesting a quote",
              );
            const quote = await tx.b2BQuoteRequest.create({
              data: {
                buyerBusinessId: businessId,
                supplierBusinessId: dto.supplierBusinessId,
                productId: product.id,
                productName: product.name,
                sku: product.sku,
                unit: product.unit,
                variantSnapshot,
                quantity,
                buyerNote: dto.note.trim(),
                requestedBy: user.id,
                keyHash,
                requestHash,
              },
              select: quoteSelect,
            });
            await this.auditQuote(tx, user, businessId, quote.id, "REQUESTED");
            return quote;
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(error.code)
        ) {
          if (attempt < 4) continue;
          throw new ConflictException("Quote changed; retry with the same key");
        }
        throw error;
      }
    throw new ConflictException("Quote not completed");
  }
  async quotes(
    user: AuthenticatedUser,
    businessId: string,
    page: QuotePageDto,
  ) {
    await this.access(user, businessId);
    const rows = await this.db.b2BQuoteRequest.findMany({
      where: {
        ...(page.side === "BUYER"
          ? { buyerBusinessId: businessId }
          : { supplierBusinessId: businessId }),
        ...(page.after ? { id: { gt: page.after } } : {}),
      },
      select: page.side === "BUYER" ? buyerQuoteSelect : quoteSelect,
      orderBy: { id: "asc" },
      take: 51,
    });
    return {
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49]!.id : null,
    };
  }
  async stockProducts(
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    page: B2BPageDto,
  ) {
    await this.access(user, businessId);
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "inventory:read",
    );
    const quote = await this.db.b2BQuoteRequest.findFirst({
      where: { id: quoteId, buyerBusinessId: businessId, status: "QUOTED" },
      select: { sku: true, unit: true, variantSnapshot: true },
    });
    if (!quote) throw new NotFoundException("Quote not found");
    const rows = await this.db.catalogProduct.findMany({
      where: {
        businessId,
        unit: quote.unit,
        isActive: true,
        ...knownB2BVariantWhere(quote.variantSnapshot),
        ...productMatch(page.query?.trim() || quote.sku),
      },
      select: {
        id: true,
        sku: true,
        name: true,
        unit: true,
        ...b2bVariantSelect,
      },
      take: 20,
      orderBy: [{ sku: "asc" }, { id: "asc" }],
    });
    return { businessId, quoteId, items: rows };
  }

  async recordPurchase(
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    dto: RecordPurchaseDto,
  ) {
    await this.access(user, businessId, true);
    if (dto.alreadyAgreed !== true)
      throw new BadRequestException("Confirm the supplier agreement first");
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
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
      const scope = { id: quoteId, buyerBusinessId: businessId };
      const quote = await tx.b2BQuoteRequest.findFirst({
        where: scope,
        select: buyerQuoteSelect,
      });
      if (!quote) throw new NotFoundException("Quote not found");
      if (
        quote.status !== "QUOTED" ||
        !quote.quotedUnitPrice ||
        !quote.currency
      )
        throw new ConflictException("An answered quote is required");
      if (quote.orderRecordedAt && quote.stockProductId === dto.stockProductId)
        return quote;
      const product = await tx.catalogProduct.findFirst({
        where: {
          businessId,
          id: dto.stockProductId,
          unit: quote.unit,
          isActive: true,
        },
        select: { id: true, unit: true, ...b2bVariantSelect },
      });
      if (!product)
        throw new NotFoundException(
          "Active stock product with matching unit not found",
        );
      assertB2BStockVariant(quote.variantSnapshot, product);
      const updated = await tx.b2BQuoteRequest.updateMany({
        where: {
          ...scope,
          revision: dto.expectedRevision,
          status: "QUOTED",
          orderRecordedAt: null,
        },
        data: {
          stockProductId: product.id,
          orderRecordedAt: new Date(),
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1)
        throw new ConflictException("Quote changed; reload before recording");
      await tx.auditLog.create({
        data: {
          businessId,
          actorId: user.id,
          actorType: "USER",
          action: "B2B_PURCHASE_RECORDED",
          resourceType: "B2BQuoteRequest",
          resourceId: quoteId,
          result: "SUCCEEDED",
        },
      });
      return tx.b2BQuoteRequest.findFirstOrThrow({
        where: scope,
        select: buyerQuoteSelect,
      });
    });
  }

  async receivePurchase(
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    dto: PurchaseDeliveryDto,
  ) {
    await this.access(user, businessId, true);
    return this.inventory.receivePurchase(user, businessId, quoteId, dto);
  }

  async reply(
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    dto: QuoteReplyDto,
  ) {
    await this.access(user, businessId, true);
    if (dto.action === "QUOTE" && (!dto.unitPrice || !dto.currency))
      throw new BadRequestException("Quote price and currency required");
    if (
      dto.action === "DECLINE" &&
      (dto.unitPrice !== undefined || dto.currency !== undefined)
    )
      throw new BadRequestException("Decline cannot set a price");
    const status = dto.action === "QUOTE" ? "QUOTED" : "DECLINED";
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      const scope = { id: quoteId, supplierBusinessId: businessId };
      if (
        !(await tx.b2BQuoteRequest.findFirst({
          where: scope,
          select: { id: true },
        }))
      )
        throw new NotFoundException("Quote not found");
      const updated = await tx.b2BQuoteRequest.updateMany({
        where: {
          ...scope,
          status: "REQUESTED",
          revision: dto.expectedRevision,
        },
        data: {
          status,
          quotedUnitPrice: status === "QUOTED" ? dto.unitPrice : null,
          currency: status === "QUOTED" ? dto.currency : null,
          supplierNote: dto.note.trim(),
          respondedBy: user.id,
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1)
        throw new ConflictException("Quote changed or already answered");
      await this.auditQuote(tx, user, businessId, quoteId, status);
      return tx.b2BQuoteRequest.findFirstOrThrow({
        where: scope,
        select: quoteSelect,
      });
    });
  }

  async cancel(
    user: AuthenticatedUser,
    businessId: string,
    quoteId: string,
    revision: number,
  ) {
    await this.access(user, businessId, true);
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      const scope = { id: quoteId, buyerBusinessId: businessId };
      if (
        !(await tx.b2BQuoteRequest.findFirst({
          where: scope,
          select: { id: true },
        }))
      )
        throw new NotFoundException("Quote not found");
      const changed = await tx.b2BQuoteRequest.updateMany({
        where: {
          ...scope,
          revision,
          status: { in: ["REQUESTED", "QUOTED"] },
          receivedQuantity: 0,
        },
        data: { status: "CANCELLED", revision: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ConflictException("Quote changed or already closed");
      await this.auditQuote(tx, user, businessId, quoteId, "CANCELLED");
      return tx.b2BQuoteRequest.findFirstOrThrow({
        where: scope,
        select: buyerQuoteSelect,
      });
    });
  }
}
