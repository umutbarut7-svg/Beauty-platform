import { randomUUID } from "node:crypto";
import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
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
import type { AuthenticatedUser } from "../src/auth/auth.types.js";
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

it("connects the shared client to retail recovery, stock, split collection and cash close over HTTP", async () => {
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
  await db.user.createMany({
    data: [owner, outsider].map(({ id, email, role }) => ({
      id,
      email,
      role,
      passwordHash: "integration-not-a-credential",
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
  const module = await Test.createTestingModule({
    controllers: [
      InventoryController,
      MonetizationController,
      CashRecoveryController,
      SalesRecoveryController,
    ],
    providers: [
      ResourceIdPipe,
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
  // Fixture identity only. This does not certify production JWT authentication.
  const guard: CanActivate = {
    canActivate(context: ExecutionContext) {
      const request = context.switchToHttp().getRequest<{
        headers: Record<string, string | undefined>;
        user?: AuthenticatedUser;
      }>();
      const actor = [owner, outsider].find(
        (candidate) => candidate.id === request.headers["x-ci-actor"],
      );
      if (!actor) throw new UnauthorizedException();
      request.user = actor;
      return true;
    },
  };
  app.useGlobalGuards(guard);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const client = (actor: AuthenticatedUser) =>
      new MvpApiClient(base, (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("x-ci-actor", actor.id);
        return fetch(input, { ...init, headers });
      });
    const api = client(owner);
    const foreign = client(outsider);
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
    const quote = catalogue.products.find((row) => row.productId === product.id);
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
    const original = evidence.charges.find((charge) => charge.method === "CASH");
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
    expect(
      await db.appointmentTicket.count({ where: { businessId } }),
    ).toBe(1);
    expect(
      await db.financialLedgerEntry.count({ where: { businessId } }),
    ).toBe(3);
    expect(await db.refundRecord.count({ where: { businessId } })).toBe(1);
    expect(
      await db.inventoryMovement.count({ where: { businessId } }),
    ).toBe(2);
    expect(await db.cashShift.count({ where: { businessId } })).toBe(1);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
}, 30000);
