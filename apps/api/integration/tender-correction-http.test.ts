import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import {
  appointmentCollection as col,
  businessInventory,
  recordAppointmentMaterials,
  salesRecovery,
  MvpApiClient,
} from "@beauty-platform/types";
import { hash } from "bcryptjs";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
)
  throw new Error("Tender acceptance requires disposable CI PostgreSQL");

const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("reconciles partial manual collections, concurrent corrections, cash close and refund history", async () => {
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
    tenant("cash-owner"),
    tenant("other-business"),
  ]);
  const { businessId } = buyer;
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

    const base = "/businesses/" + businessId + "/financial";
    const scope = { businessId, appointmentId: appointment.id };
    const shift = await client.request<{ id: string }>(
      base + "/cash-shift",
      "POST",
      { amountMinor: "1000", currency: "TRY", requestId: randomUUID() },
    );
    const collect = (method: col.Method, amountMinor: string) =>
      col.writeCollection(client, scope, {
        method,
        amountMinor,
        requestId: randomUUID(),
      });
    const pos = await collect("POS", "6000");
    const cash = await collect("CASH", "4000");
    const drawer = async () =>
      (
        await client.request<{ current: { expectedClosingMinor: string } }>(
          base + "/cash-shift",
        )
      ).current.expectedClosingMinor;
    expect(await drawer()).toBe("5000");
    const edit = () =>
      col.correctTender(client, scope, pos, "CASH", "Wrong key selected");
    await expect(
      col.correctTender(vendor, scope, pos, "CASH", "Wrong key selected"),
    ).rejects.toMatchObject({ status: 403 });
    await db.businessMember.create({
      data: { userId: supplier.owner.id, businessId, role: "MANAGER" },
    });
    await expect(
      col.correctTender(vendor, scope, pos, "CASH", "Wrong key selected"),
    ).rejects.toMatchObject({ status: 403 });
    await Promise.all([edit(), edit()]);
    await expect(
      col.correctTender(
        client,
        scope,
        pos,
        "BANK_TRANSFER",
        "Concurrent stale edit",
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(await drawer()).toBe("11000");
    const read = async () =>
      col.parseCollection(
        await client.request(
          base + "/appointments/" + appointment.id + "/collection",
        ),
        scope,
      );
    const sale = await read();
    expect(sale.remainingMinor).toBe("0");
    const corrected = sale.items.find((x) => x.id === pos.id)!;
    expect(corrected).toMatchObject({ revision: 1, method: "CASH" });
    expect(
      (await col.readCorrections(client, scope, corrected)).items,
    ).toMatchObject([
      { priorMethod: "POS", method: "CASH", actorId: buyer.owner.id },
    ]);
    await col.correctTender(
      client,
      scope,
      cash,
      "BANK_TRANSFER",
      "Verified transfer",
    );
    expect(await drawer()).toBe("7000");
    await client.request(base + "/refunds", "POST", {
      originalEntryId: pos.id,
      amountMinor: "500",
      reason: "Partial return",
      idempotencyKey: randomUUID(),
    });
    await expect(
      col.correctTender(
        client,
        scope,
        corrected,
        "BANK_TRANSFER",
        "Already refunded",
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(await drawer()).toBe("6500");
    const closed = await client.request(
      base + "/cash-shift/" + shift.id + "/close",
      "POST",
      { countedMinor: "6400", varianceReason: "Physical shortage" },
    );
    expect(closed).toMatchObject({
      expectedClosingMinor: "6500",
      closingVarianceMinor: "-100",
    });
    const transfer = (await read()).items.find((x) => x.id === cash.id)!;
    await expect(
      col.correctTender(client, scope, transfer, "CASH", "Already closed"),
    ).rejects.toMatchObject({ status: 409 });
    const report = await client.request<{
      totals: { netMinor: string; tenders: unknown[] }[];
    }>(base + "/daily-close");
    expect(report.totals[0]?.netMinor).toBe("9500");
    expect(report.totals[0]?.tenders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          method: "CASH",
          collectedMinor: "6000",
          refundedMinor: "500",
        }),
        expect.objectContaining({
          method: "BANK_TRANSFER",
          collectedMinor: "4000",
        }),
      ]),
    );
    expect(
      await db.financialLedgerEntry.count({
        where: { businessId, type: "CHARGE" },
      }),
    ).toBe(2);
    expect(
      (
        await db.financialLedgerEntry.findUniqueOrThrow({
          where: { id: pos.id },
        })
      ).tenderMethod,
    ).toBe("POS");
    expect(await db.tenderCorrection.count({ where: { businessId } })).toBe(2);
    expect(
      await db.auditLog.count({
        where: { businessId, action: "financial.tender_corrected" },
      }),
    ).toBe(2);
    await expect(
      db.tenderCorrection.deleteMany({ where: { businessId } }),
    ).rejects.toThrow();

    await expect(
      client.request(
        base + "/appointments/" + appointment.id + "/ticket",
        "POST",
        { discountPercent: 10, products: [] },
      ),
    ).rejects.toMatchObject({ status: 409 });
    const product = await db.catalogProduct.create({
      data: {
        businessId,
        sku: "RETAIL",
        name: "Salon shampoo",
        price: "50",
        currency: "TRY",
        unit: "UNIT",
        stockQuantity: 4,
        lowStockThreshold: 1,
      },
    });
    const draft = {
      requestId: randomUUID(),
      discountPercent: 10,
      products: [
        {
          productId: product.id,
          quantity: 2,
          expectedRevision: product.revision,
          expectedUnitAmountMinor: "5000",
        },
      ],
    };
    const recover = () =>
      salesRecovery.createRecoveredTicket(
        client,
        businessId,
        buyer.owner.id,
        null,
        draft,
      );
    const ticket = await recover();
    expect(ticket.discountMinor).toBe("1000");
    expect((await recover()).id).toBe(ticket.id);
    const paid = await col.writeCollection(
      client,
      { businessId, ticketId: ticket.id, retail: true },
      { amountMinor: "9000", method: "POS", requestId: randomUUID() },
    );
    const itemReturn = {
      quantity: 1,
      reason: "Unopened return",
      restock: true,
      requestId: randomUUID(),
      allocations: [{ originalEntryId: paid.id, amountMinor: "4500" }],
    };
    const refundProduct = () =>
      client.request(
        base + "/tickets/" + ticket.id + "/lines/1/returns",
        "POST",
        itemReturn,
      );
    await refundProduct();
    await refundProduct();
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: product.id } })
      ).stockQuantity.toString(),
    ).toBe("3");
    expect(await client.request(base + "/daily-close")).toMatchObject({
      totals: [{ netMinor: "14000", discountMinor: "1000" }],
    });

    const cut = await db.service.create({
      data: {
        businessId,
        categoryId: category.id,
        name: "Cut",
        slug: "cut",
        durationMinutes: 30,
        price: "100",
        currency: "TRY",
      },
    });
    const end = new Date(completedAt.getTime() - 3600000);
    const visit = await db.appointment.create({
      data: {
        businessId,
        staffId: staff.id,
        businessCustomerId: customer.id,
        serviceId: cut.id,
        status: "COMPLETED",
        startsAt: new Date(end.getTime() - 1800000),
        endsAt: end,
        completedAt: end,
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
        appointmentId: visit.id,
        rateId: rate.id,
        basisPoints: 2000,
        serviceMinor: 10000n,
        amountMinor: 2000n,
        currency: "TRY",
        actorId: buyer.owner.id,
        reason: "Synthetic earned commission",
      },
    });

    await recordAppointmentMaterials(client, businessId, visit.id, {
      reason: "No materials",
      noMaterials: true,
      items: [],
    });
    const visitScope = { businessId, appointmentId: visit.id };
    await salesRecovery.createRecoveredTicket(
      client,
      businessId,
      buyer.owner.id,
      visit.id,
      { requestId: randomUUID(), discountPercent: 10, products: [] },
    );
    const income = async () =>
      (
        await businessInventory.readServiceContribution(client, businessId)
      ).items.find((row) => row.serviceId === cut.id);
    const first = await col.writeCollection(client, visitScope, {
      amountMinor: "4000",
      method: "POS",
      requestId: randomUUID(),
    });
    expect(await income()).toMatchObject({
      collected: "4000",
      missingCollection: "1",
      contribution: null,
    });
    await col.writeCollection(client, visitScope, {
      amountMinor: "5000",
      method: "BANK_TRANSFER",
      requestId: randomUUID(),
    });
    expect(await income()).toMatchObject({
      collected: "9000",
      commission: "2000",
      contribution: "7000",
    });
    await client.request(base + "/refunds", "POST", {
      originalEntryId: first.id,
      amountMinor: "500",
      reason: "Partial service refund",
      idempotencyKey: randomUUID(),
    });
    expect(await income()).toMatchObject({
      refunded: "500",
      commission: "2000",
      contribution: "6500",
    });
    expect(await client.request(base + "/summary")).toMatchObject({
      netRevenueMinor: "22500",
    });
    expect(await client.request(base + "/daily-close")).toMatchObject({
      totals: [{ netMinor: "22500", discountMinor: "2000" }],
    });
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 20000);
