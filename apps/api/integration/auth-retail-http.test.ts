import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { hash } from "bcryptjs";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import {
  MvpApiClient,
  appointmentCollection,
  cashRecovery,
  financialCash,
  salesRecovery,
  salesTicket,
  ticketReturn,
} from "@beauty-platform/types";
import { afterAll, expect, it, vi } from "vitest";
import { AuthController } from "../src/auth/auth.controller.js";
import { AuthGuard } from "../src/auth/auth.guard.js";
import { AuthService, type AuthResult } from "../src/auth/auth.service.js";
import type { AuthenticatedUser } from "../src/auth/auth.types.js";
import { RolesGuard } from "../src/auth/roles.guard.js";
import { PermissionsService } from "../src/auth/permissions.service.js";
import { ResourceIdPipe } from "../src/businesses/resource-id.pipe.js";
import type { PrismaService } from "../src/database/prisma.service.js";
import { GlobalizationEngine } from "../src/globalization/globalization-engine.service.js";
import { AuditService } from "../src/infrastructure/audit.service.js";
import { InventoryController } from "../src/inventory/inventory.controller.js";
import { InventoryService } from "../src/inventory/inventory.service.js";
import { CashRecoveryController } from "../src/monetization/cash-recovery.controller.js";
import { CashRecoveryService } from "../src/monetization/cash-recovery.service.js";
import { MonetizationController } from "../src/monetization/monetization.controller.js";
import { MonetizationEngine } from "../src/monetization/monetization-engine.service.js";
import { MonetizationService } from "../src/monetization/monetization.service.js";
import { SalesRecoveryController } from "../src/monetization/sales-recovery.controller.js";
import { SalesRecoveryService } from "../src/monetization/sales-recovery.service.js";
import { StaffEarningsService } from "../src/monetization/staff-earnings.service.js";
import { StaffPerformanceService } from "../src/monetization/staff-performance.service.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
  "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public"
) {
  throw new Error("Retail acceptance requires the isolated CI database");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
const prisma = db as unknown as PrismaService;
afterAll(() => db.$disconnect());

it("authenticates real JWT sessions and protects the full retail HTTP journey", async () => {
  const key = randomUUID();
  const makeActor = (prefix: string): AuthenticatedUser => ({
    id: prefix + "-" + key,
    email: prefix + "-" + key + "@example.test",
    role: "BUSINESS_OWNER",
  });
  const owner = makeActor("owner");
  const outsider = makeActor("outsider");
  const businessId = "retail-" + key;
  const foreignId = "foreign-" + key;
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  await db.user.createMany({
    data: [owner, outsider].map(({ id, email, role }) => ({
      id,
      email,
      role,
      passwordHash,
    })),
  });
  await db.business.createMany({
    data: [
      { id: businessId, slug: businessId, name: "Synthetic retail" },
      { id: foreignId, slug: foreignId, name: "Synthetic foreign" },
    ],
  });
  await db.businessMember.createMany({
    data: [
      { businessId, userId: owner.id, role: "BUSINESS_OWNER" },
      {
        businessId: foreignId,
        userId: outsider.id,
        role: "BUSINESS_OWNER",
      },
    ],
  });
  const customer = await db.businessCustomer.create({
    data: { businessId, firstName: "CI", lastName: "Retail" },
  });
  const product = await db.catalogProduct.create({
    data: {
      businessId,
      sku: "CI-RETAIL",
      name: "Synthetic product",
      price: "50.00",
      currency: "TRY",
      unit: "UNIT",
      stockQuantity: "5",
    },
  });
  const permissions = new PermissionsService(prisma);
  const globalization = new GlobalizationEngine();
  const engine = new MonetizationEngine(globalization);
  const finance = new MonetizationService(
    prisma,
    permissions,
    new AuditService(prisma),
    engine,
    globalization,
  );
  const cash = new CashRecoveryService(prisma, permissions, finance);
  const sales = new SalesRecoveryService(
    prisma,
    permissions,
    finance,
    new StaffEarningsService(prisma, permissions, engine, finance),
    new StaffPerformanceService(prisma, permissions, engine),
  );
  const jwt = new JwtService();
  const module = await Test.createTestingModule({
    controllers: [
      AuthController,
      InventoryController,
      MonetizationController,
      CashRecoveryController,
      SalesRecoveryController,
    ],
    providers: [
      ResourceIdPipe,
      { provide: AuthService, useValue: new AuthService(prisma, jwt) },
      {
        provide: InventoryService,
        useValue: new InventoryService(prisma, permissions),
      },
      { provide: MonetizationService, useValue: finance },
      { provide: CashRecoveryService, useValue: cash },
      { provide: SalesRecoveryService, useValue: sales },
    ],
  }).compile();
  const app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  app.useGlobalGuards(
    new AuthGuard(new Reflector(), jwt, prisma),
    new RolesGuard(new Reflector()),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const accessSecret = randomUUID() + randomUUID();
  vi.stubEnv("JWT_ACCESS_SECRET", accessSecret);
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const api = new MvpApiClient(base);
    const foreign = new MvpApiClient(base);
    const anonymous = new MvpApiClient(base);
    await expect(anonymous.request("/auth/me")).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      api.signIn("login", owner.email, "wrong-password"),
    ).rejects.toMatchObject({ status: 401 });
    expect(await api.signIn("login", owner.email, password)).toMatchObject({
      id: owner.id,
      role: owner.role,
    });
    expect(await api.request("/auth/me")).toEqual(owner);
    await foreign.signIn("login", outsider.email, password);

    const customerApi = new MvpApiClient(base);
    const email = "registered-" + key + "@example.test";
    const registered = await customerApi.signIn("register", email, password);
    expect(registered.role).toBe("CUSTOMER");
    expect(await customerApi.request("/auth/me")).toMatchObject({
      id: registered.id,
      email,
      role: "CUSTOMER",
    });
    expect(
      await db.customer.findUnique({ where: { userId: registered.id } }),
    ).not.toBeNull();
    await expect(
      financialCash.readCashDesk(customerApi, businessId),
    ).rejects.toMatchObject({ status: 403 });
    await customerApi.logout();
    await expect(customerApi.request("/auth/me")).rejects.toMatchObject({
      status: 401,
    });

    // Separate sessions let refresh races exercise server-side rotation without
    // sharing the in-memory client's generation counter.
    const session = await anonymous.request<AuthResult>("/auth/login", "POST", {
      email: owner.email,
      password,
    });
    const refresh = () =>
      new MvpApiClient(base).request<AuthResult>("/auth/refresh", "POST", {
        refreshToken: session.refreshToken,
      });
    const rotations = await Promise.allSettled([refresh(), refresh()]);
    const accepted = rotations.filter((r) => r.status === "fulfilled");
    const rejected = rotations.filter((r) => r.status === "rejected");
    expect(accepted).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ status: 401 });
    const rotated = accepted[0]?.value;
    if (!rotated) throw new Error("Missing rotated session");
    expect(rotated.refreshToken).not.toBe(session.refreshToken);
    await expect(refresh()).rejects.toMatchObject({ status: 401 });
    const statusFor = async (token: string) =>
      (
        await fetch(base + "/auth/me", {
          headers: { authorization: "Bearer " + token },
        })
      ).status;
    expect(await statusFor(rotated.accessToken)).toBe(200);
    expect(await statusFor(rotated.refreshToken)).toBe(401);
    const claims = {
      sub: owner.id,
      email: owner.email,
      role: owner.role,
      type: "access",
    };
    const expired = await jwt.signAsync(claims, {
      secret: accessSecret,
      expiresIn: -1,
    });
    const forged = await jwt.signAsync(claims, {
      secret: randomUUID() + randomUUID(),
      expiresIn: "15m",
    });
    const wrongType = await jwt.signAsync(
      { ...claims, type: "refresh" },
      { secret: accessSecret, expiresIn: "15m" },
    );
    expect(await statusFor(expired)).toBe(401);
    expect(await statusFor(forged)).toBe(401);
    expect(await statusFor(wrongType)).toBe(401);
    await anonymous.request("/auth/logout", "POST", {
      refreshToken: rotated.refreshToken,
    });
    await expect(
      anonymous.request("/auth/refresh", "POST", {
        refreshToken: rotated.refreshToken,
      }),
    ).rejects.toMatchObject({ status: 401 });

    await expect(
      financialCash.readCashDesk(foreign, businessId),
    ).rejects.toMatchObject({ status: 403 });

    const open = await cashRecovery.prepareRecovery(
      api,
      businessId,
      owner.id,
      randomUUID(),
      { kind: "open", amountMinor: "10000" },
    );
    await cashRecovery.executeRecovery(api, businessId, owner.id, open);
    const shift = (await financialCash.readCashDesk(api, businessId)).current;
    expect(shift).toMatchObject({ expectedClosingMinor: "10000" });
    if (!shift) throw new Error("Missing opening shift");

    const catalogue = await salesTicket.readSaleProducts(api, businessId);
    const quote = catalogue.products.find(
      (row) => row.productId === product.id,
    );
    if (!quote) throw new Error("Missing product quote");
    const draft = {
      requestId: randomUUID(),
      businessCustomerId: customer.id,
      products: [salesTicket.selectProduct(quote, "2")],
    };
    const ticket = await salesRecovery.createRecoveredTicket(
      api,
      businessId,
      owner.id,
      null,
      draft,
    );
    expect(
      await salesRecovery.createRecoveredTicket(
        api,
        businessId,
        owner.id,
        null,
        draft,
      ),
    ).toEqual(ticket);
    const stock = () =>
      db.catalogProduct.findUniqueOrThrow({ where: { id: product.id } });
    expect((await stock()).stockQuantity.toString()).toBe("3");

    const scope = { businessId, ticketId: ticket.id, retail: true as const };
    const collect = (
      method: "CASH" | "POS",
      amountMinor: string,
      requestId: string,
    ) =>
      salesRecovery.submitSalesRecovery(api, businessId, owner.id, requestId, {
        kind: "collection",
        saleId: ticket.id,
        retail: true,
        method,
        amountMinor,
      });
    expect(
      (await appointmentCollection.readAppointmentCollection(api, scope))
        .remainingMinor,
    ).toBe("10000");
    const cashKey = randomUUID();
    const cashCharge = await collect("CASH", "6000", cashKey);
    expect(await collect("CASH", "6000", cashKey)).toEqual(cashCharge);
    await collect("POS", "4000", randomUUID());
    const collected = await appointmentCollection.readAppointmentCollection(
      api,
      scope,
    );
    expect(collected.remainingMinor).toBe("0");
    expect(collected.items).toHaveLength(2);
    await expect(
      appointmentCollection.readAppointmentCollection(foreign, scope),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      appointmentCollection.readAppointmentCollection(foreign, {
        ...scope,
        businessId: foreignId,
      }),
    ).rejects.toMatchObject({ status: 404 });

    const evidence = await ticketReturn.readRefundEvidence(
      api,
      scope,
      ticket.id,
    );
    const original = evidence.charges.find(
      (charge) => charge.method === "CASH",
    );
    if (!original) throw new Error("Missing cash refund evidence");
    const returnKey = randomUUID();
    const command = {
      requestId: returnKey,
      position: 1,
      quantity: 1,
      restock: true,
      reason: "Synthetic acceptance return",
      allocations: [{ originalEntryId: original.id, amountMinor: "5000" }],
    };
    const amounts = ticketReturn.validateReturn(evidence, command);
    expect(amounts).toEqual({ refundMinor: "5000", waivedMinor: "0" });
    const { requestId, ...details } = command;
    const recovery = {
      kind: "return" as const,
      ticketId: ticket.id,
      waivedMinor: amounts.waivedMinor,
      ...details,
    };
    const returned = await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      requestId,
      recovery,
    );
    expect(
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        requestId,
        recovery,
      ),
    ).toEqual(returned);
    expect((await stock()).stockQuantity.toString()).toBe("4");
    const updatedEvidence = await ticketReturn.readRefundEvidence(
      api,
      scope,
      ticket.id,
    );
    expect(updatedEvidence.ticket.lines[0]?.returnedQuantity).toBe(1);
    expect(
      updatedEvidence.charges.find((charge) => charge.id === original.id),
    ).toMatchObject({ refundedMinor: "5000", refundableMinor: "1000" });

    const desk = await financialCash.readCashDesk(api, businessId);
    expect(desk.current?.expectedClosingMinor).toBe("11000");
    const close = await cashRecovery.prepareRecovery(
      api,
      businessId,
      owner.id,
      randomUUID(),
      {
        kind: "close",
        shiftId: shift.id,
        countedMinor: "11000",
        varianceReason: "",
      },
    );
    await cashRecovery.executeRecovery(api, businessId, owner.id, close);
    const finalDesk = await financialCash.readCashDesk(api, businessId);
    expect(finalDesk.current).toBeNull();
    expect(finalDesk.lastClosed).toMatchObject({
      expectedClosingMinor: "11000",
      countedClosingMinor: "11000",
      closingVarianceMinor: "0",
    });
    expect(await db.appointmentTicket.count({ where: { businessId } })).toBe(1);
    expect(await db.financialLedgerEntry.count({ where: { businessId } })).toBe(
      3,
    );
    expect(await db.refundRecord.count({ where: { businessId } })).toBe(1);
    expect(await db.inventoryMovement.count({ where: { businessId } })).toBe(2);
    expect(await db.cashShift.count({ where: { businessId } })).toBe(1);
    await db.businessMember.deleteMany({
      where: { businessId, userId: owner.id },
    });
    await expect(
      financialCash.readCashDesk(api, businessId),
    ).rejects.toMatchObject({ status: 403 });
    await api.logout();
    await foreign.logout();
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
}, 30000);
