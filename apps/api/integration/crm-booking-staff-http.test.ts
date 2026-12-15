import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { hash } from "bcryptjs";
import { DateTime } from "luxon";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import {
  MvpApiClient,
  appointmentCollection,
  readAppointmentMaterials,
  recordAppointmentMaterials,
  cashRecovery,
  financialCash,
  salesRecovery,
  salesTicket,
  ticketReturn,
  businessAppointments,
  businessCustomers,
  staffFinance,
} from "@beauty-platform/types";
import { afterAll, expect, it, vi } from "vitest";
import { AuthController } from "../src/auth/auth.controller.js";
import { AuthGuard } from "../src/auth/auth.guard.js";
import { AuthService } from "../src/auth/auth.service.js";
import type { AuthenticatedUser } from "../src/auth/auth.types.js";
import { RolesGuard } from "../src/auth/roles.guard.js";
import { PermissionsService } from "../src/auth/permissions.service.js";
import { StaffController } from "../src/businesses/businesses.controller.js";
import { BusinessesService } from "../src/businesses/businesses.service.js";
import { ResourceIdPipe } from "../src/businesses/resource-id.pipe.js";
import type { PrismaService } from "../src/database/prisma.service.js";
import { GlobalizationEngine } from "../src/globalization/globalization-engine.service.js";
import { AuditService } from "../src/infrastructure/audit.service.js";
import {
  AppointmentMaterialsController,
  InventoryController,
} from "../src/inventory/inventory.controller.js";
import { InventoryService } from "../src/inventory/inventory.service.js";
import { AppointmentsController } from "../src/appointments/appointments.controller.js";
import { AppointmentsService } from "../src/appointments/appointments.service.js";
import { AvailabilityService } from "../src/appointments/availability.service.js";
import { CustomersController } from "../src/customers/customers.controller.js";
import { CustomersService } from "../src/customers/customers.service.js";
import { CashRecoveryController } from "../src/monetization/cash-recovery.controller.js";
import { CashRecoveryService } from "../src/monetization/cash-recovery.service.js";
import { MonetizationController } from "../src/monetization/monetization.controller.js";
import { MonetizationEngine } from "../src/monetization/monetization-engine.service.js";
import { MonetizationService } from "../src/monetization/monetization.service.js";
import { SalesRecoveryController } from "../src/monetization/sales-recovery.controller.js";
import { SalesRecoveryService } from "../src/monetization/sales-recovery.service.js";
import { StaffEarningsController } from "../src/monetization/staff-earnings.controller.js";
import { StaffPerformanceController } from "../src/monetization/staff-performance.controller.js";
import { StaffEarningsService } from "../src/monetization/staff-earnings.service.js";
import { StaffPerformanceService } from "../src/monetization/staff-performance.service.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
  "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public"
) {
  throw new Error("CRM acceptance requires the isolated CI database");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
const prisma = db as unknown as PrismaService;
afterAll(() => db.$disconnect());

it("reconciles the synthetic Restart Hair Design pilot through authenticated HTTP", async () => {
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
      {
        id: businessId,
        slug: businessId,
        name: "Synthetic Restart Hair Design pilot",
        status: "ACTIVE",
        timezone: "UTC",
      },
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
  const monday = DateTime.utc().plus({ weeks: 1 }).startOf("week");
  const day = monday.toISODate();
  if (!day) throw new Error("Missing fixture date");
  await db.businessSettings.create({ data: { businessId } });
  await db.workingHour.create({
    data: {
      businessId,
      dayOfWeek: "MONDAY",
      openTime: "09:00",
      closeTime: "12:00",
    },
  });
  const category = await db.serviceCategory.create({
    data: { businessId, name: "CI service", slug: "ci-service" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "CI haircut",
      slug: "ci-haircut",
      price: "1000",
      durationMinutes: 30,
      currency: "TRY",
    },
  });
  const product = await db.catalogProduct.create({
    data: {
      businessId,
      sku: "PILOT-PRODUCT",
      name: "Synthetic pilot product",
      price: "200",
      currency: "TRY",
      unit: "UNIT",
      stockQuantity: "5",
    },
  });
  const location = await db.location.create({
    data: { businessId, name: "CI salon", address: "CI only", city: "Test" },
  });
  const foreignLocation = await db.location.create({
    data: {
      businessId: foreignId,
      name: "Foreign salon",
      address: "CI only",
      city: "Test",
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
  const earnings = new StaffEarningsService(
    prisma,
    permissions,
    engine,
    finance,
  );
  const performance = new StaffPerformanceService(prisma, permissions, engine);
  const sales = new SalesRecoveryService(
    prisma,
    permissions,
    finance,
    earnings,
    performance,
  );
  const jwt = new JwtService();
  const module = await Test.createTestingModule({
    controllers: [
      AuthController,
      AppointmentsController,
      CustomersController,
      StaffController,
      InventoryController,
      AppointmentMaterialsController,
      StaffEarningsController,
      StaffPerformanceController,
      MonetizationController,
      CashRecoveryController,
      SalesRecoveryController,
    ],
    providers: [
      ResourceIdPipe,
      {
        provide: BusinessesService,
        useValue: new BusinessesService(prisma, permissions),
      },
      { provide: AuthService, useValue: new AuthService(prisma, jwt) },
      {
        provide: AppointmentsService,
        useValue: new AppointmentsService(
          prisma,
          permissions,
          new AvailabilityService(prisma),
        ),
      },
      {
        provide: CustomersService,
        useValue: new CustomersService(prisma, permissions),
      },
      {
        provide: InventoryService,
        useValue: new InventoryService(prisma, permissions),
      },
      { provide: StaffEarningsService, useValue: earnings },
      { provide: StaffPerformanceService, useValue: performance },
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
  vi.stubEnv("ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID", businessId);
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const api = new MvpApiClient(base);
    const foreign = new MvpApiClient(base);
    await api.signIn("login", owner.email, password);
    await foreign.signIn("login", outsider.email, password);

    const staffPath = `/businesses/${businessId}/staff`;
    const staffFields = {
      firstName: "CI",
      lastName: "Staff",
      displayName: "CI Staff",
    };
    await expect(
      api.request(staffPath, "POST", {
        ...staffFields,
        locationIds: [location.id, foreignLocation.id],
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      foreign.request(staffPath, "POST", {
        ...staffFields,
        locationIds: [location.id],
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.staff.count({ where: { businessId } })).toBe(0);
    const staff = await api.request<{
      id: string;
      locations: Array<{
        businessId: string;
        locationId: string;
        staffId: string;
      }>;
    }>(staffPath, "POST", {
      ...staffFields,
      locationIds: [location.id, location.id],
    });
    expect(staff.locations).toMatchObject([
      { businessId, staffId: staff.id, locationId: location.id },
    ]);
    await db.staffProfileService.create({
      data: { businessId, staffId: staff.id, serviceId: service.id },
    });
    await db.staffWorkingHour.create({
      data: {
        businessId,
        staffId: staff.id,
        dayOfWeek: "MONDAY",
        startTime: "09:00",
        endTime: "12:00",
      },
    });

    const crm = businessCustomers.prepareCustomerCreate(
      businessId,
      randomUUID(),
      {
        firstName: "CI",
        lastName: "Offline",
        phone: "",
        email: "crm-" + key + "@example.test",
      },
    );
    const customer = await businessCustomers.postCrmCreate(
      api,
      businessId,
      crm,
    );
    expect(await businessCustomers.postCrmCreate(api, businessId, crm)).toEqual(
      customer,
    );
    await expect(
      businessCustomers.postCrmCreate(foreign, businessId, crm),
    ).rejects.toMatchObject({ status: 403 });
    const note = businessCustomers.prepareNoteCreate(
      businessId,
      customer.id,
      randomUUID(),
      "Synthetic salon note",
    );
    const receipt = await businessCustomers.postCrmCreate(
      api,
      businessId,
      note,
    );
    expect(
      await businessCustomers.postCrmCreate(api, businessId, note),
    ).toEqual(receipt);
    expect(
      await businessCustomers.readCustomerNotes(api, businessId, customer.id),
    ).toEqual([
      expect.objectContaining({
        id: receipt.id,
        content: "Synthetic salon note",
      }),
    ]);
    const detail = await businessCustomers.readBusinessCustomer(
      api,
      businessId,
      customer.id,
    );
    expect(detail.customer).toMatchObject({
      firstName: "CI",
      lastName: "Offline",
    });
    const listed = await businessCustomers.listBusinessCustomers(
      api,
      businessId,
      "Offline",
      1,
    );
    expect(listed.items.map((row) => row.id)).toContain(customer.id);
    const profile = await db.businessCustomer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(profile).toMatchObject({
      userCustomerId: null,
      marketingConsent: false,
      smsConsent: false,
      emailConsent: false,
    });
    await expect(
      businessCustomers.readBusinessCustomer(foreign, businessId, customer.id),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      businessCustomers.readBusinessCustomer(foreign, foreignId, customer.id),
    ).rejects.toMatchObject({ status: 404 });

    const customers = await businessAppointments.readBookingCustomers(
      api,
      businessId,
      "Offline",
    );
    expect(customers.items).toContainEqual(
      expect.objectContaining({
        id: customer.id,
        accountKind: "CRM_ONLY",
      }),
    );
    const options = await businessAppointments.readBookingOptions(
      api,
      businessId,
    );
    expect(options).toContainEqual(
      expect.objectContaining({
        staffId: staff.id,
        serviceId: service.id,
        locations: expect.arrayContaining([
          expect.objectContaining({ id: location.id }),
        ]),
      }),
    );
    const quote = await businessAppointments.readBookingQuote(
      api,
      businessId,
      {
        accountKind: "CRM_ONLY",
        businessCustomerId: customer.id,
        staffMemberId: staff.id,
        serviceId: service.id,
        locationId: location.id,
        date: day,
      },
      "UTC",
    );
    expect(quote).toMatchObject({ price: "1000.00", currency: "TRY" });
    const slot = quote.slots[0];
    if (!slot) throw new Error("Missing booking slot");
    expect(() =>
      businessAppointments.prepareBooking(quote, slot, randomUUID(), false),
    ).toThrow();
    const booking = businessAppointments.prepareBooking(
      quote,
      slot,
      randomUUID(),
      true,
    );
    const appointment = await businessAppointments.postBooking(
      api,
      businessId,
      booking,
    );
    expect(
      await businessAppointments.postBooking(api, businessId, booking),
    ).toEqual(appointment);
    const row = await db.appointment.findUniqueOrThrow({
      where: { id: appointment.id },
    });
    expect(row).toMatchObject({
      businessCustomerId: customer.id,
      customerId: null,
      staffId: staff.id,
    });
    const rateKey = randomUUID();
    const rate = {
      kind: "staff-rate" as const,
      staffId: staff.id,
      basisPoints: 2000,
      reason: "CI service commission",
    };
    const rateReceipt = await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      rateKey,
      rate,
    );
    expect(
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        rateKey,
        rate,
      ),
    ).toEqual(rateReceipt);

    for (const status of [
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
    ] as const) {
      const page = await businessAppointments.readAppointmentDay(
        api,
        businessId,
        day,
        "UTC",
      );
      const current = page.items.find((item) => item.id === appointment.id);
      if (!current) throw new Error("Missing appointment in business calendar");
      await businessAppointments.changeAppointmentStatus(
        api,
        businessId,
        current,
        status,
        "",
      );
    }
    const history = await businessAppointments.readAppointmentHistory(
      api,
      businessId,
      appointment.id,
    );
    expect(history.map((entry) => entry.toStatus)).toEqual([
      "PENDING",
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
    ]);
    const material = await db.catalogProduct.create({
      data: {
        businessId,
        sku: "PILOT-MATERIAL",
        name: "Synthetic pilot material",
        price: "10",
        currency: "TRY",
        unit: "ML",
        stockQuantity: "5",
      },
    });
    const routine = {
      reason: "Pilot service material",
      items: [{ productId: material.id, quantity: "1.125" }],
    };
    expect(
      await readAppointmentMaterials(api, businessId, appointment.id),
    ).toBeNull();
    const recordedMaterial = await recordAppointmentMaterials(
      api,
      businessId,
      appointment.id,
      routine,
    );
    expect(
      await recordAppointmentMaterials(
        api,
        businessId,
        appointment.id,
        routine,
      ),
    ).toEqual(recordedMaterial);
    expect(
      await readAppointmentMaterials(api, businessId, appointment.id),
    ).toEqual(recordedMaterial);
    await expect(
      readAppointmentMaterials(foreign, businessId, appointment.id),
    ).rejects.toMatchObject({ status: 403 });
    expect(recordedMaterial.items).toMatchObject([
      { productId: material.id, quantityAfter: "3.875" },
    ]);
    expect(
      await db.inventoryMovement.count({
        where: { businessId, productId: material.id },
      }),
    ).toBe(1);

    const appointmentDetail = await businessCustomers.readCustomerAppointment(
      api,
      businessId,
      customer.id,
      appointment.id,
    );
    expect(appointmentDetail).toMatchObject({
      status: "COMPLETED",
      businessCustomerId: customer.id,
    });
    const activity = await businessCustomers.readCustomerActivity(
      api,
      businessId,
      customer.id,
      "appointments",
    );
    expect(activity.items.map((item) => item.id)).toContain(appointment.id);

    const open = await cashRecovery.prepareRecovery(
      api,
      businessId,
      owner.id,
      randomUUID(),
      { kind: "open", amountMinor: "100000" },
    );
    await cashRecovery.executeRecovery(api, businessId, owner.id, open);
    const shift = (await financialCash.readCashDesk(api, businessId)).current;
    if (!shift) throw new Error("Missing cash shift");
    expect(shift.expectedClosingMinor).toBe("100000");
    const ticket = await salesRecovery.createRecoveredTicket(
      api,
      businessId,
      owner.id,
      appointment.id,
      { requestId: randomUUID(), products: [] },
    );
    expect(ticket.lines).toEqual([
      expect.objectContaining({ kind: "SERVICE", unitAmountMinor: "100000" }),
    ]);
    const payment = {
      kind: "collection" as const,
      saleId: appointment.id,
      retail: false,
      method: "CASH" as const,
      amountMinor: "40000",
    };
    const paymentKey = randomUUID();
    const charged = await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      paymentKey,
      payment,
    );
    expect(
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        paymentKey,
        payment,
      ),
    ).toEqual(charged);
    for (const [method, amountMinor] of [
      ["POS", "40000"],
      ["BANK_TRANSFER", "20000"],
    ] as const) {
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        randomUUID(),
        { ...payment, method, amountMinor },
      );
    }
    expect(
      await appointmentCollection.readAppointmentCollection(api, {
        businessId,
        appointmentId: appointment.id,
      }),
    ).toMatchObject({ remainingMinor: "0", currency: "TRY" });
    const payments = await businessCustomers.readCustomerActivity(
      api,
      businessId,
      customer.id,
      "payments",
    );
    expect(
      payments.items
        .map((item) => ("amountMinor" in item ? item.amountMinor : null))
        .sort(),
    ).toEqual(["20000", "40000", "40000"]);
    expect(payments.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          appointmentId: appointment.id,
          currency: "TRY",
          type: "CHARGE",
        }),
      ]),
    );

    const catalogue = await salesTicket.readSaleProducts(api, businessId);
    const productQuote = catalogue.products.find(
      (row) => row.productId === product.id,
    );
    if (!productQuote) throw new Error("Missing pilot product quote");
    const retailDraft = {
      requestId: randomUUID(),
      businessCustomerId: customer.id,
      products: [salesTicket.selectProduct(productQuote, "1")],
    };
    const retail = await salesRecovery.createRecoveredTicket(
      api,
      businessId,
      owner.id,
      null,
      retailDraft,
    );
    expect(
      await salesRecovery.createRecoveredTicket(
        api,
        businessId,
        owner.id,
        null,
        retailDraft,
      ),
    ).toEqual(retail);
    const stock = () =>
      db.catalogProduct.findUniqueOrThrow({ where: { id: product.id } });
    expect((await stock()).stockQuantity.toString()).toBe("4");
    await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      randomUUID(),
      { ...payment, saleId: retail.id, retail: true, amountMinor: "20000" },
    );

    const refundEvidence = await ticketReturn.readRefundEvidence(
      api,
      { businessId, ticketId: retail.id, retail: true },
      retail.id,
    );
    const original = refundEvidence.charges.find(
      (charge) => charge.method === "CASH",
    );
    if (!original) throw new Error("Missing pilot cash charge");
    const refund = {
      kind: "return" as const,
      ticketId: retail.id,
      position: 1,
      quantity: 1,
      restock: true,
      reason: "Synthetic pilot product return",
      allocations: [{ originalEntryId: original.id, amountMinor: "20000" }],
      waivedMinor: "0",
    };
    const refundKey = randomUUID();
    const returned = await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      refundKey,
      refund,
    );
    expect(
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        refundKey,
        refund,
      ),
    ).toEqual(returned);
    expect((await stock()).stockQuantity.toString()).toBe("5");

    const commissionKey = randomUUID();
    const commission = {
      kind: "staff-commission" as const,
      staffId: staff.id,
      appointmentId: appointment.id,
    };
    const posted = await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      commissionKey,
      commission,
    );
    expect(
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        commissionKey,
        commission,
      ),
    ).toEqual(posted);
    const earningsPage = await staffFinance.readEarnings(
      api,
      businessId,
      staff.id,
    );
    const earning = earningsPage.items.find(
      (item) => item.id === posted.resultId,
    );
    if (!earning) throw new Error("Missing posted commission");
    expect(earning).toMatchObject({
      amountMinor: "20000",
      currency: "TRY",
      appointmentId: appointment.id,
      payment: null,
    });
    const staffPayment = {
      kind: "staff-payment" as const,
      staffId: staff.id,
      earningId: earning.id,
      amountMinor: "20000",
      method: "BANK_TRANSFER" as const,
      reference: "CI-" + key.toUpperCase(),
    };
    const staffPaymentKey = randomUUID();
    const paid = await salesRecovery.submitSalesRecovery(
      api,
      businessId,
      owner.id,
      staffPaymentKey,
      staffPayment,
    );
    expect(
      await salesRecovery.submitSalesRecovery(
        api,
        businessId,
        owner.id,
        staffPaymentKey,
        staffPayment,
      ),
    ).toEqual(paid);
    const paidPage = await staffFinance.readEarnings(api, businessId, staff.id);
    expect(paidPage.items).toEqual([
      expect.objectContaining({
        id: earning.id,
        payment: expect.objectContaining({
          method: "BANK_TRANSFER",
          reference: staffPayment.reference,
        }),
      }),
    ]);
    const report = await staffFinance.readStaffReport(api, businessId);
    const staffRow = report.rows.find((item) => item.staffId === staff.id);
    expect(staffRow).toMatchObject({
      currentRate: 2000,
      posted: [
        expect.objectContaining({
          currency: "TRY",
          accruedMinor: "20000",
          paidMinor: "20000",
          unpaidMinor: "0",
        }),
      ],
    });
    await expect(
      staffFinance.readEarnings(foreign, businessId, staff.id),
    ).rejects.toMatchObject({ status: 403 });
    const desk = await financialCash.readCashDesk(api, businessId);
    expect(desk.current?.expectedClosingMinor).toBe("140000");
    const close = await cashRecovery.prepareRecovery(
      api,
      businessId,
      owner.id,
      randomUUID(),
      {
        kind: "close",
        shiftId: shift.id,
        countedMinor: "140000",
        varianceReason: "",
      },
    );
    await cashRecovery.executeRecovery(api, businessId, owner.id, close);
    await cashRecovery.executeRecovery(api, businessId, owner.id, close);
    expect(
      (await financialCash.readCashDesk(api, businessId)).lastClosed,
    ).toMatchObject({
      expectedClosingMinor: "140000",
      countedClosingMinor: "140000",
      closingVarianceMinor: "0",
    });
    const cashAudit = await db.auditLog.findMany({
      where: {
        businessId,
        resourceType: "CashShift",
        resourceId: shift.id,
      },
      select: { action: true, actorId: true, result: true },
      orderBy: { action: "asc" },
    });
    expect(cashAudit).toEqual([
      {
        action: "financial.cash_shift_closed",
        actorId: owner.id,
        result: "SUCCEEDED",
      },
      {
        action: "financial.cash_shift_opened",
        actorId: owner.id,
        result: "SUCCEEDED",
      },
    ]);
    const ledger = await db.financialLedgerEntry.findMany({
      where: { businessId, type: { in: ["CHARGE", "REFUND"] } },
      select: {
        type: true,
        tenderMethod: true,
        currency: true,
        amountMinor: true,
      },
    });
    expect(ledger).toHaveLength(5);
    expect(ledger).toEqual(
      expect.arrayContaining([
        {
          type: "CHARGE",
          tenderMethod: "CASH",
          currency: "TRY",
          amountMinor: 40000n,
        },
        {
          type: "CHARGE",
          tenderMethod: "POS",
          currency: "TRY",
          amountMinor: 40000n,
        },
        {
          type: "CHARGE",
          tenderMethod: "BANK_TRANSFER",
          currency: "TRY",
          amountMinor: 20000n,
        },
        {
          type: "CHARGE",
          tenderMethod: "CASH",
          currency: "TRY",
          amountMinor: 20000n,
        },
        {
          type: "REFUND",
          tenderMethod: "CASH",
          currency: "TRY",
          amountMinor: 20000n,
        },
      ]),
    );
    expect(
      ledger.reduce(
        (net, entry) =>
          net +
          (entry.type === "REFUND" ? -entry.amountMinor : entry.amountMinor),
        0n,
      ),
    ).toBe(100000n);
    expect(await db.refundRecord.count({ where: { businessId } })).toBe(1);
    expect(await db.inventoryMovement.count({ where: { businessId } })).toBe(3);
    await api.logout();
    await foreign.logout();
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
}, 60000);
