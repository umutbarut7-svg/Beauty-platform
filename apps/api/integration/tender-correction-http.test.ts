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
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 20000);
