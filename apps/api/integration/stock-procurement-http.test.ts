import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import {
  businessInventory,
  b2bVariantKey,
  MvpApiClient,
  recordAppointmentMaterials,
  type B2BQuote,
} from "@beauty-platform/types";
import sharp from "sharp";
import { hash } from "bcryptjs";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
)
  throw new Error("Stock acceptance requires disposable CI PostgreSQL");

const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

const verifyProcurement = async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  async function tenant(prefix: string) {
    const owner = await db.user.create({
      data: {
        email: `${prefix}-${key}@example.test`,
        passwordHash,
        role: "BUSINESS_OWNER",
      },
    });
    const business = await db.business.create({
      data: {
        name: prefix,
        slug: `${prefix}-${key}`,
        timezone: "UTC",
        isPublic: true,
      },
    });
    await db.businessMember.create({
      data: {
        businessId: business.id,
        userId: owner.id,
        role: "BUSINESS_OWNER",
      },
    });
    return { owner, businessId: business.id };
  }
  const [buyer, supplier] = await Promise.all([
    tenant("stock-buyer"),
    tenant("stock-supplier"),
  ]);
  const { businessId } = buyer;
  await db.supplierProfile.create({
    data: {
      businessId: supplier.businessId,
      kind: "WHOLESALER",
      description: "Synthetic",
      isListed: true,
    },
  });
  const local = await db.catalogProduct.create({
    data: {
      businessId,
      sku: "CARE",
      name: "Care concentrate",
      price: "75",
      currency: "TRY",
      unit: "UNIT",
      stockQuantity: 4,
      lowStockThreshold: 5,
      brand: "Synthetic Brand",
      modelName: "Care model",
      seriesName: "Care series",
      colorCode: "T-01",
    },
  });
  const source = await db.catalogProduct.create({
    data: {
      businessId: supplier.businessId,
      sku: local.sku,
      name: local.name,
      price: "4",
      currency: "TRY",
      unit: "UNIT",
      b2bAvailable: true,
      brand: local.brand,
      modelName: local.modelName,
      seriesName: local.seriesName,
      colorCode: local.colorCode,
    },
  });
  const category = await db.serviceCategory.create({
    data: { businessId, name: "Care", slug: "care" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "Care",
      slug: "care",
      durationMinutes: 30,
      price: "100",
      currency: "TRY",
    },
  });
  const staff = await db.staff.create({
    data: {
      businessId,
      firstName: "CI",
      lastName: "Staff",
      displayName: "CI Staff",
    },
  });
  const customer = await db.businessCustomer.create({
    data: { businessId, firstName: "CI" },
  });
  const completedAt = new Date(Date.now() - 60 * 60 * 1000);
  const appointment = await db.appointment.create({
    data: {
      businessId,
      businessCustomerId: customer.id,
      serviceId: service.id,
      staffId: staff.id,
      status: "COMPLETED",
      startsAt: new Date(completedAt.getTime() - 1_800_000),
      endsAt: completedAt,
      completedAt,
      price: "100",
      currency: "TRY",
    },
  });
  const rate = await db.staffCommissionRate.create({
    data: {
      businessId,
      staffId: staff.id,
      reason: "Synthetic commission configuration",
      actorId: buyer.owner.id,
      basisPoints: 2000,
      requestId: randomUUID(),
      effectiveAt: new Date(completedAt.getTime() - 86_400_000),
    },
  });
  await db.staffEarning.create({
    data: {
      id: randomUUID(),
      businessId,
      staffId: staff.id,
      appointmentId: appointment.id,
      rateId: rate.id,
      basisPoints: 2000,
      serviceMinor: 10000n,
      amountMinor: 2000n,
      currency: "TRY",
      actorId: buyer.owner.id,
      reason: "Synthetic earned commission",
    },
  });
  const charge = await db.financialLedgerEntry.create({
    data: {
      businessId,
      type: "CHARGE",
      amountMinor: 10000n,
      currency: "TRY",
      sourceType: "APPOINTMENT",
      sourceId: appointment.id,
      idempotencyKey: randomUUID(),
      reason: "Synthetic collection",
    },
  });
  const refund = await db.financialLedgerEntry.create({
    data: {
      businessId,
      type: "REFUND",
      amountMinor: 500n,
      currency: "TRY",
      sourceType: "APPOINTMENT",
      sourceId: appointment.id,
      reversalOfId: charge.id,
      idempotencyKey: randomUUID(),
      reason: "Synthetic refund",
    },
  });
  await db.refundRecord.create({
    data: {
      businessId,
      originalEntryId: charge.id,
      ledgerEntryId: refund.id,
      amountMinor: 500n,
      currency: "TRY",
      actorId: buyer.owner.id,
      idempotencyKey: randomUUID(),
      reason: "Synthetic refund",
    },
  });

  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  vi.stubEnv("MVP_B2B_ENABLED", "true");
  let app: NestFastifyApplication | undefined;
  try {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, "127.0.0.1");
    const client = new MvpApiClient(await app.getUrl());
    const vendor = new MvpApiClient(await app.getUrl());
    await Promise.all([
      client.signIn("login", buyer.owner.email, password),
      vendor.signIn("login", supplier.owner.email, password),
    ]);
    // Explicit public product-name search uses the selected business only,
    // never the internal, inactive or other-tenant inventory rows.
    const searchProduct = {
      businessId,
      name: "Pilot Mask 100%",
      brand: "Synthetic Brand",
      price: "11",
      currency: "TRY",
      unit: "UNIT" as const,
      isPublic: true,
      stockQuantity: 1,
    };
    const [exact, similar, privateItem, inactive, foreign] = await Promise.all([
      db.catalogProduct.create({ data: { ...searchProduct, sku: "SEARCH_1" } }),
      db.catalogProduct.create({
        data: {
          ...searchProduct,
          name: "Pilot Mask 100X",
          sku: "SEARCH_2",
          stockQuantity: 0,
        },
      }),
      db.catalogProduct.create({
        data: { ...searchProduct, sku: "SEARCH_3", isPublic: false },
      }),
      db.catalogProduct.create({
        data: { ...searchProduct, sku: "SEARCH_4", isActive: false },
      }),
      db.catalogProduct.create({
        data: {
          ...searchProduct,
          sku: "SEARCH_5",
          businessId: supplier.businessId,
        },
      }),
    ]);
    try {
      const publicPath = `/mvp/v1/catalog/${businessId}/products?q=`;
      const search = async (q: string) =>
        client.request<{
          items: { id: string; availability: string }[];
          nextCursor: string | null;
        }>(publicPath + encodeURIComponent(q));
      const literal = await search("100%");
      expect(literal.items.map((item) => item.id)).toEqual([exact.id]);
      const matches = await search("synthetic brand");
      expect(matches.items.map((item) => item.id).sort()).toEqual(
        [exact.id, similar.id].sort(),
      );
      expect(
        matches.items.find((item) => item.id === similar.id)?.availability,
      ).toBe("OUT_OF_STOCK");
      expect((await search("SEARCH_1")).items.map((item) => item.id)).toEqual([
        exact.id,
      ]);
      expect((await search("not-listed")).items).toEqual([]);
      await expect(search("x")).rejects.toMatchObject({ status: 400 });
      expect(literal.items[0]).not.toHaveProperty("stockQuantity");
      expect(literal.items[0]).not.toHaveProperty("unitCost");
    } finally {
      await db.catalogProduct.deleteMany({
        where: {
          id: {
            in: [exact.id, similar.id, privateItem.id, inactive.id, foreign.id],
          },
        },
      });
    }
    const opening = businessInventory.prepareProductImport(
      businessId,
      randomUUID(),
      "OPEN-1\tMask\t\t10\tTRY\tG\t80\t215,5\t0,123456",
    );
    const post = () =>
      businessInventory.postProductImport(client, businessId, opening);
    const openingItems = await post();
    expect(await post()).toEqual(openingItems);
    const openedId = openingItems[0]!.id;
    const imported = await db.catalogProduct.findUniqueOrThrow({
      where: { id: openedId },
    });
    expect(imported.unitCost?.toString()).toBe("0.123456");
    expect(imported.stockQuantity.toString()).toBe("215.5");
    expect(imported.isPublic).toBe(false);
    const movementsAtOpen = await db.inventoryMovement.findMany({
      where: { businessId, productId: openedId },
    });
    expect(movementsAtOpen).toHaveLength(1);
    expect(movementsAtOpen[0]).toMatchObject({
      direction: "IN",
      unitCost: null,
      costCurrency: null,
    });
    expect(movementsAtOpen[0]!.quantityAfter.toString()).toBe("215.5");
    await expect(
      businessInventory.postProductImport(vendor, businessId, opening),
    ).rejects.toThrow();
    await expect(
      businessInventory.postProductImport(client, businessId, {
        ...opening,
        products: [{ ...opening.products[0]!, openingQuantity: "216" }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const buyerScope = `/businesses/${businessId}/b2b`;
    const vendorScope = `/businesses/${supplier.businessId}/b2b`;
    // The supplier alone controls this thumbnail. The buyer can read it
    // through the listed catalog but cannot mutate it from its own tenant.
    const photoPath = `/businesses/${supplier.businessId}/products/${source.id}`;
    const readThumbnail = async () => {
      const catalog = await client.request<{
        items: { id: string; b2bThumbnail: string | null }[];
      }>(buyerScope + `/suppliers/${supplier.businessId}/products`);
      const entry = catalog.items.find((item) => item.id === source.id);
      expect(entry).toBeDefined();
      return entry!.b2bThumbnail;
    };
    expect(await readThumbnail()).toBeNull();
    const photo = await sharp({
      create: { width: 256, height: 128, channels: 3, background: "purple" },
    })
      .withMetadata()
      .jpeg()
      .toBuffer();
    await vendor.request(photoPath, "PATCH", {
      expectedRevision: source.revision,
      b2bThumbnail: photo.toString("base64"),
    });
    const published = await readThumbnail();
    expect(published).toBeTruthy();
    const metadata = await sharp(Buffer.from(published!, "base64")).metadata();
    expect(metadata).toMatchObject({ format: "jpeg", width: 192, height: 96 });
    expect(metadata.exif).toBeUndefined();
    const clearPhoto = {
      expectedRevision: source.revision + 1,
      b2bThumbnail: "",
    };
    await expect(
      client.request(photoPath, "PATCH", clearPhoto),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      vendor.request(photoPath, "PATCH", {
        ...clearPhoto,
        b2bThumbnail: "https://example.invalid/tracking.jpg",
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.request(
        `/businesses/${businessId}/products/${source.id}`,
        "PATCH",
        clearPhoto,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      vendor.request(photoPath, "PATCH", {
        ...clearPhoto,
        expectedRevision: source.revision,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await readThumbnail()).toBe(published);
    await vendor.request(photoPath, "PATCH", clearPhoto);
    expect(await readThumbnail()).toBe("");
    const unchanged = await db.catalogProduct.findUniqueOrThrow({
      where: { id: source.id },
    });
    expect(unchanged.price.toString()).toBe(source.price.toString());
    expect(unchanged.stockQuantity.toString()).toBe(
      source.stockQuantity.toString(),
    );
    expect(unchanged.revision).toBe(source.revision + 2);
    const listed = await client.request<{ items: { id: string }[] }>(
      buyerScope + "/suppliers?productQuery=Care+concentrate",
    );
    expect(listed.items).toContainEqual(
      expect.objectContaining({ id: supplier.businessId }),
    );
    expect(
      (
        await businessInventory.readProducts(
          client,
          businessId,
          undefined,
          true,
        )
      ).items.map(({ id }) => id),
    ).toEqual([local.id]);
    const expectedVariant = b2bVariantKey({
      sku: source.sku,
      unit: source.unit,
      brand: source.brand,
      modelName: source.modelName,
      seriesName: source.seriesName,
      colorCode: source.colorCode,
    });
    const quoteInput = {
      supplierBusinessId: supplier.businessId,
      productId: source.id,
      quantity: "10",
      note: "",
      idempotencyKey: randomUUID(),
      expectedVariant,
    };
    await expect(
      client.request(buyerScope + "/quotes", "POST", {
        ...quoteInput,
        expectedVariant: b2bVariantKey({
          sku: source.sku,
          unit: source.unit,
          colorCode: "T-02",
        }),
      }),
    ).rejects.toMatchObject({ status: 409 });
    const quote = await client.request<B2BQuote>(
      buyerScope + "/quotes",
      "POST",
      quoteInput,
    );
    expect(quote.variantSnapshot).toMatchObject({
      brand: "Synthetic Brand",
      modelName: "Care model",
      seriesName: "Care series",
      colorCode: "T-01",
    });
    // A subsequent supplier catalogue edit must not rewrite the quote.
    await db.catalogProduct.update({
      where: { id: source.id },
      data: { colorCode: "T-02", revision: { increment: 1 } },
    });
    const offered = await vendor.request<B2BQuote>(
      vendorScope + `/quotes/${quote.id}/reply`,
      "POST",
      {
        expectedRevision: quote.revision,
        action: "QUOTE",
        unitPrice: "3",
        currency: "TRY",
        note: "",
      },
    );
    const path = buyerScope + "/quotes/" + quote.id;
    const purchase = {
      expectedRevision: offered.revision,
      stockProductId: local.id,
      alreadyAgreed: true,
    };
    await expect(
      client.request(path + "/purchase", "POST", {
        ...purchase,
        stockProductId: source.id,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(offered.variantSnapshot).toEqual(quote.variantSnapshot);
    const wrong = await db.catalogProduct.create({
      data: {
        businessId,
        sku: "CARE-WRONG",
        name: local.name,
        price: "75",
        currency: "TRY",
        unit: "UNIT",
        stockQuantity: 4,
        brand: local.brand,
        modelName: local.modelName,
        seriesName: local.seriesName,
        colorCode: "T-02",
      },
    });
    const matches = await client.request<{ items: { id: string }[] }>(
      path + "/stock-products?query=Care+concentrate",
    );
    expect(matches.items.map(({ id }) => id)).toEqual([local.id]);
    await expect(
      client.request(path + "/purchase", "POST", {
        ...purchase,
        stockProductId: wrong.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await db.catalogProduct.delete({ where: { id: wrong.id } });
    const ordered = await client.request<B2BQuote>(
      path + "/purchase",
      "POST",
      purchase,
    );
    expect(await client.request(path + "/purchase", "POST", purchase)).toEqual(
      ordered,
    );
    expect(
      await db.catalogProduct.findUnique({ where: { id: local.id } }),
    ).toMatchObject({ stockQuantity: local.stockQuantity });

    const input = {
      expectedRevision: ordered.revision,
      quantity: "4",
      idempotencyKey: randomUUID(),
    };
    await expect(
      vendor.request(
        vendorScope + `/quotes/${quote.id}/receipts`,
        "POST",
        input,
      ),
    ).rejects.toMatchObject({ status: 404 });
    // A receiving variant edit must block the movement before stock or
    // purchase quantities change; the same request is safe to retry.
    await db.catalogProduct.update({
      where: { id: local.id },
      data: { colorCode: "T-02", revision: { increment: 1 } },
    });
    await expect(
      client.request(path + "/receipts", "POST", input),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await db.catalogProduct.findUniqueOrThrow({ where: { id: local.id } }),
    ).toMatchObject({ stockQuantity: local.stockQuantity });
    const unchangedOrder = await db.b2BQuoteRequest.findUniqueOrThrow({
      where: { id: quote.id },
    });
    expect(unchangedOrder.receivedQuantity.toString()).toBe("0");
    expect(unchangedOrder.revision).toBe(ordered.revision);
    await db.catalogProduct.update({
      where: { id: local.id },
      data: { colorCode: local.colorCode, revision: { increment: 1 } },
    });
    const receipt = await client.request(path + "/receipts", "POST", input);
    expect(receipt).toMatchObject({
      businessId,
      productId: local.id,
      quantityAfter: "8",
      receivedQuantity: "4",
    });
    expect(await client.request(path + "/receipts", "POST", input)).toEqual(
      receipt,
    );
    await expect(
      client.request(path + "/receipts", "POST", { ...input, quantity: "5" }),
    ).rejects.toMatchObject({ status: 409 });
    const final = {
      expectedRevision: ordered.revision + 1,
      quantity: "6",
      idempotencyKey: randomUUID(),
    };
    await expect(
      client.request(path + "/receipts", "POST", { ...final, quantity: "7" }),
    ).rejects.toMatchObject({ status: 400 });
    const concurrent = await Promise.allSettled([
      client.request(path + "/receipts", "POST", final),
      client.request(path + "/receipts", "POST", {
        ...final,
        idempotencyKey: randomUUID(),
      }),
    ]);
    expect(
      concurrent.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(concurrent).toContainEqual(
      expect.objectContaining({
        status: "rejected",
        reason: expect.objectContaining({ status: 409 }),
      }),
    );
    const movements = await businessInventory.readMovements(
      client,
      businessId,
      local.id,
    );
    expect(movements.items).toHaveLength(2);
    expect(
      movements.items.map(({ purchaseQuoteId }) => purchaseQuoteId),
    ).toEqual([quote.id, quote.id]);
    expect(
      (
        await businessInventory.readProducts(
          client,
          businessId,
          undefined,
          true,
        )
      ).items,
    ).toEqual([]);

    const cost = await businessInventory.readProductCost(
      client,
      businessId,
      local.id,
    );
    await businessInventory.saveProductCost(
      client,
      businessId,
      cost,
      "1.5",
      "TRY",
    );
    await expect(
      businessInventory.readProductCost(vendor, businessId, local.id),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (await businessInventory.readServiceContribution(client, businessId))
        .items,
    ).toContainEqual(
      expect.objectContaining({
        serviceId: service.id,
        contribution: null,
        missingMaterials: "1",
      }),
    );
    await recordAppointmentMaterials(client, businessId, appointment.id, {
      reason: "Synthetic consumption",
      items: [{ productId: local.id, quantity: "2" }],
    });
    await businessInventory.saveProductCost(
      client,
      businessId,
      await businessInventory.readProductCost(client, businessId, local.id),
      "2.5",
      "TRY",
    );
    expect(
      (await businessInventory.readServiceContribution(client, businessId))
        .items,
    ).toEqual([
      expect.objectContaining({
        serviceId: service.id,
        collected: "10000",
        refunded: "500",
        materials: "300",
        commission: "2000",
        contribution: "7200",
      }),
    ]);
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: local.id } })
      ).stockQuantity.toString(),
    ).toBe("12");
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: source.id } })
      ).stockQuantity.toString(),
    ).toBe("0");
    const mixedService = await db.service.create({
      data: {
        businessId,
        categoryId: category.id,
        name: "Mixed care",
        slug: "mixed-care",
        durationMinutes: 30,
        price: "100",
        currency: "TRY",
      },
    });
    const mixed = await db.appointment.create({
      data: {
        businessId,
        businessCustomerId: customer.id,
        serviceId: mixedService.id,
        status: "COMPLETED",
        startsAt: appointment.startsAt,
        endsAt: completedAt,
        completedAt,
        price: "100",
        currency: "TRY",
      },
    });
    await db.appointmentTicket.create({
      data: {
        businessId,
        appointmentId: mixed.id,
        currency: "TRY",
        createdById: buyer.owner.id,
        lines: {
          create: [
            {
              position: 1,
              kind: "SERVICE",
              referenceId: mixedService.id,
              label: mixedService.name,
              quantity: 1,
              unitAmountMinor: 10000n,
            },
            {
              position: 2,
              kind: "PRODUCT",
              referenceId: local.id,
              label: local.name,
              quantity: 1,
              unitAmountMinor: 2000n,
            },
          ],
        },
      },
    });
    async function collectPart() {
      await db.financialLedgerEntry.create({
        data: {
          businessId,
          type: "CHARGE",
          amountMinor: 6000n,
          currency: "TRY",
          sourceType: "APPOINTMENT",
          sourceId: mixed.id,
          idempotencyKey: randomUUID(),
          reason: "Synthetic combined collection",
        },
      });
    }
    const readMixed = async () =>
      (
        await businessInventory.readServiceContribution(client, businessId)
      ).items.find((row) => row.serviceId === mixedService.id);
    await collectPart();
    expect(await readMixed()).toMatchObject({
      collected: "0",
      missingCollection: "1",
      contribution: null,
    });
    await collectPart();
    await recordAppointmentMaterials(client, businessId, mixed.id, {
      reason: "No materials",
      noMaterials: true,
      items: [],
    });
    expect(await readMixed()).toMatchObject({
      collected: "10000",
      missingCollection: "0",
      materials: "0",
      missingCommission: "1",
      contribution: null,
    });

    // One visit, two service prices, two uses of the same SKU and a single staff earning.
    const split = await Promise.all(
      ["Color", "Cut"].map((name) =>
        db.service.create({
          data: {
            businessId,
            categoryId: category.id,
            name,
            slug: name.toLowerCase(),
            durationMinutes: 30,
            price: "100",
            currency: "TRY",
          },
        }),
      ),
    );
    const booked = split.map(({ id, name }, index) => ({
      serviceId: id,
      name,
      price: index ? "40.00" : "1.20",
      quantity: index ? 1 : 50,
    }));
    const visit = await db.appointment.create({
      data: {
        businessId,
        businessCustomerId: customer.id,
        serviceId: split[0]!.id,
        bookingLabel: "Color + Cut",
        additionalServiceIds: [split[1]!.id],
        bookedServiceLines: booked,
        staffId: staff.id,
        status: "COMPLETED",
        startsAt: new Date(completedAt.getTime() - 7200000),
        endsAt: new Date(completedAt.getTime() - 3600000),
        completedAt,
        price: "100",
        currency: "TRY",
      },
    });
    await db.appointmentTicket.create({
      data: {
        businessId,
        appointmentId: visit.id,
        currency: "TRY",
        createdById: buyer.owner.id,
        discountPercent: 10,
        discountMinor: 1000n,
        lines: {
          create: split.map(({ id, name }, index) => ({
            position: index + 1,
            kind: "SERVICE",
            referenceId: id,
            label: name,
            quantity: index ? 1 : 50,
            unitAmountMinor: index ? 3600n : 108n,
          })),
        },
      },
    });
    await db.staffEarning.create({
      data: {
        id: randomUUID(),
        businessId,
        staffId: staff.id,
        appointmentId: visit.id,
        rateId: rate.id,
        basisPoints: 2000,
        serviceMinor: 9000n,
        amountMinor: 1800n,
        currency: "TRY",
        actorId: buyer.owner.id,
        reason: "Synthetic split",
      },
    });
    await db.financialLedgerEntry.create({
      data: {
        businessId,
        type: "CHARGE",
        amountMinor: 9000n,
        currency: "TRY",
        sourceType: "APPOINTMENT",
        sourceId: visit.id,
        idempotencyKey: randomUUID(),
        reason: "Synthetic split",
      },
    });
    const endpoint = `/businesses/${businessId}/appointments/${visit.id}/materials`;
    const reason = "Split consumption";
    for (const serviceId of [undefined, service.id]) {
      await expect(
        client.request(endpoint, "POST", {
          reason,
          items: [{ productId: local.id, quantity: "1", serviceId }],
        }),
      ).rejects.toMatchObject({ status: 400 });
    }
    const command = {
      reason,
      items: split.map(({ id }, index) => ({
        serviceId: id,
        productId: local.id,
        quantity: index ? "1" : "2",
      })),
    };
    const result = await client.request(endpoint, "POST", command);
    expect(await client.request(endpoint, "POST", command)).toEqual(result);
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: local.id } })
      ).stockQuantity.toString(),
    ).toBe("9");
    const report = await client.request<{ items: { serviceId: string }[] }>(
      `/businesses/${businessId}/products/service-contribution`,
    );
    expect(
      report.items.find((row) => row.serviceId === split[0]!.id),
    ).toMatchObject({
      grossMinor: "6000",
      discountMinor: "600",
      collectedMinor: "5400",
      commissionMinor: "1080",
      materialMinor: "500",
      contributionMinor: "3820",
      usage: [{ productId: local.id, quantity: "2", unit: "UNIT" }],
    });
    expect(
      report.items.find((row) => row.serviceId === split[1]!.id),
    ).toMatchObject({
      grossMinor: "4000",
      discountMinor: "400",
      collectedMinor: "3600",
      commissionMinor: "720",
      materialMinor: "250",
      contributionMinor: "2630",
      usage: [{ productId: local.id, quantity: "1", unit: "UNIT" }],
    });

    const ids = Array.from({ length: 100 }, () => randomUUID());
    await db.service.createMany({
      data: ids.map((id) => ({
        id,
        businessId,
        categoryId: category.id,
        name: "Care",
        slug: "care-" + id,
        durationMinutes: 30,
        price: "100",
        currency: "TRY",
      })),
    });
    await db.appointment.createMany({
      data: ids.map((serviceId) => ({
        businessId,
        businessCustomerId: customer.id,
        serviceId,
        status: "COMPLETED" as const,
        startsAt: appointment.startsAt,
        endsAt: completedAt,
        completedAt,
        price: "100",
        currency: "TRY",
      })),
    });
    const first = await businessInventory.readServiceContribution(
      client,
      businessId,
    );
    expect(first.items).toHaveLength(100);
    const all = await businessInventory.moreServiceContribution(
      client,
      businessId,
      first,
    );
    expect(all.until).toBe(first.until);
    expect(all.nextCursor).toBeNull();
    expect(all.items.map((row) => row.serviceId)).toEqual(
      [
        ...ids,
        service.id,
        mixedService.id,
        ...split.map(({ id }) => id),
      ].sort(),
    );
    await expect(
      businessInventory.readServiceContribution(
        vendor,
        businessId,
        first.nextCursor!,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      businessInventory.readServiceContribution(
        vendor,
        supplier.businessId,
        first.nextCursor!,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      businessInventory.readServiceContribution(client, businessId, "invalid"),
    ).rejects.toMatchObject({ status: 400 });
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
};

// Bound the complete multi-step scenario on shared runners. Individual
// transaction, lock and HTTP deadlines remain unchanged.
it(
  "links internal B2B purchases, atomic deliveries and frozen service costs across tenant boundaries",
  verifyProcurement,
  15_000,
);
