import { ProductOrdersService } from "../src/monetization/product-orders.js";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { DateTime } from "luxon";
import { afterAll, expect, it, vi } from "vitest";
import { MonetizationService } from "../src/monetization/monetization.service.js";
import { AppointmentsService } from "../src/appointments/appointments.service.js";
import { AvailabilityService } from "../src/appointments/availability.service.js";
import { PermissionsService } from "../src/auth/permissions.service.js";
import type { PrismaService } from "../src/database/prisma.service.js";

if (
  process.env.STAGE32_TEST_DATABASE_URL !==
  "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public"
) {
  throw new Error(
    "Appointment integration tests require the isolated Stage 32 CI database",
  );
}

const db = new PrismaClient({
  datasourceUrl: process.env.STAGE32_TEST_DATABASE_URL,
});
const prisma = db as unknown as PrismaService;
const availability = new AvailabilityService(prisma);
const appointments = new AppointmentsService(
  prisma,
  new PermissionsService(prisma),
  availability,
);

afterAll(() => db.$disconnect());

it("creates, reschedules and cancels appointments under PostgreSQL transaction locks", async () => {
  const key = randomUUID();
  const owner = {
    id: `booking-owner-${key}`,
    email: `booking-owner-${key}@example.test`,
    role: "BUSINESS_OWNER" as const,
  };
  const customer = {
    id: `booking-customer-${key}`,
    email: `booking-customer-${key}@example.test`,
    role: "CUSTOMER" as const,
  };
  const businessId = `booking-${key}`;
  const monday = DateTime.utc().plus({ weeks: 1 }).startOf("week");
  const startsAt = monday.set({ hour: 10 }).toJSDate();
  const rescheduledAt = monday.set({ hour: 11 }).toJSDate();

  await db.user.createMany({
    data: [owner, customer].map((user) => ({
      ...user,
      passwordHash: "integration-not-a-credential",
    })),
  });
  await db.customer.create({ data: { userId: customer.id } });
  await db.business.create({
    data: {
      id: businessId,
      name: "Booking test",
      slug: businessId,
      timezone: "UTC",
      status: "ACTIVE",
    },
  });
  await db.businessMember.create({
    data: { businessId, userId: owner.id, role: "BUSINESS_OWNER" },
  });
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
    data: { businessId, name: "Test", slug: "test" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "Test",
      slug: "test",
      price: "100",
      durationMinutes: 30,
    },
  });
  const location = await db.location.create({
    data: { businessId, name: "Test", address: "CI only", city: "Test" },
  });
  const staff = await db.staff.create({
    data: {
      businessId,
      firstName: "Test",
      lastName: "Staff",
      displayName: "Test Staff",
    },
  });
  await db.staffLocation.create({
    data: { businessId, staffId: staff.id, locationId: location.id },
  });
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

  const created = await appointments.create(customer, businessId, {
    staffMemberId: staff.id,
    serviceId: service.id,
    locationId: location.id,
    startsAt: startsAt.toISOString(),
    customerNote: "synthetic customer consultation",
    internalNote: "customer must not set private business note",
  });
  expect(created).toMatchObject({
    businessId,
    startsAt,
    status: "PENDING",
    customerNote: "synthetic customer consultation",
  });
  expect(created).not.toHaveProperty("internalNote");
  expect(
    (await db.appointment.findUniqueOrThrow({ where: { id: created.id } }))
      .internalNote,
  ).toBeNull();
  await appointments.update(owner, businessId, created.id, {
    internalNote: "synthetic business-only note",
  });
  expect(await appointments.get(owner, businessId, created.id)).toMatchObject({
    internalNote: "synthetic business-only note",
  });
  const own = await appointments.get(customer, businessId, created.id);
  expect(own).not.toHaveProperty("internalNote");
  expect(own.customerNote).toBe("synthetic customer consultation");
  const ownList = await appointments.list(customer, businessId);
  expect(
    ownList.find((row: { id: string }) => row.id === created.id),
  ).not.toHaveProperty("internalNote");
  const reschedule = () =>
    appointments.update(owner, businessId, created.id, {
      staffMemberId: staff.id,
      startsAt: rescheduledAt.toISOString(),
    });
  const calculate = vi.spyOn(availability, "calculate");
  try {
    const abort = Object.assign(new Error("serialization rollback"), {
      code: "P2034",
    });
    calculate.mockRejectedValueOnce(abort);
    const rescheduled = await reschedule();
    expect(calculate.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(rescheduled).toMatchObject({
      startsAt: rescheduledAt,
      status: "PENDING",
    });
    calculate
      .mockClear()
      .mockRejectedValueOnce(
        Object.assign(new Error("timeout"), { code: "P2028" }),
      );
    await expect(reschedule()).rejects.toMatchObject({ code: "P2028" });
    expect(calculate).toHaveBeenCalledTimes(1);
  } finally {
    calculate.mockRestore();
  }
  const cancelled = await appointments.cancel(
    customer,
    businessId,
    created.id,
    {},
  );
  expect(cancelled).toMatchObject({
    status: "CANCELLED",
    cancelledById: customer.id,
  });
  expect(cancelled).not.toHaveProperty("internalNote");
  expect(
    (await db.appointment.findUniqueOrThrow({ where: { id: created.id } }))
      .internalNote,
  ).toBe("synthetic business-only note");

  expect(
    await db.appointmentStatusHistory.count({
      where: { businessId, appointmentId: created.id, toStatus: "CANCELLED" },
    }),
  ).toBe(1);

  // Reuse the same isolated catalogue and real transaction implementation.
  const profile = await db.businessCustomer.create({
    data: {
      businessId,
      firstName: "Offline",
      lastName: "Fixture",
      phone: "+905550000001",
    },
  });
  const offline = {
    businessCustomerId: profile.id,
    accountKind: "CRM_ONLY" as const,
    staffMemberId: staff.id,
    serviceId: service.id,
    locationId: location.id,
    startsAt: startsAt.toISOString(),
    endsAt: monday.set({ hour: 10, minute: 30 }).toJSDate().toISOString(),
    price: "100.00",
    currency: service.currency,
    requestId: randomUUID(),
    customerAgreed: true as const,
  };
  vi.stubEnv("ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID", "");
  try {
    await expect(
      appointments.managerCreate(owner, businessId, offline),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv("ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID", businessId);
    await expect(
      appointments.managerCreate(customer, businessId, offline),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      appointments.managerCreate(owner, businessId, {
        ...offline,
        accountKind: "LINKED",
      }),
    ).rejects.toMatchObject({ status: 409 });
    const beforeUsers = await db.user.count({
      where: { id: { in: [owner.id, customer.id] } },
    });
    const beforeCustomer = await db.customer.findUniqueOrThrow({
      where: { userId: customer.id },
    });
    const createdOffline = await appointments.managerCreate(
      owner,
      businessId,
      offline,
    );
    expect(
      await appointments.managerCreate(owner, businessId, offline),
    ).toEqual(createdOffline);
    const saved = await db.appointment.findUniqueOrThrow({
      where: { id: createdOffline.id },
    });
    expect(saved).toMatchObject({
      businessId,
      customerId: null,
      businessCustomerId: profile.id,
      status: "PENDING",
    });
    expect(
      await db.user.count({ where: { id: { in: [owner.id, customer.id] } } }),
    ).toBe(beforeUsers);
    expect(
      await db.customer.findUniqueOrThrow({ where: { userId: customer.id } }),
    ).toEqual(beforeCustomer);
    expect(
      await db.appointmentStatusHistory.count({
        where: { businessId, appointmentId: saved.id },
      }),
    ).toBe(1);
    await expect(
      appointments.get(customer, businessId, saved.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      appointments.cancel(customer, businessId, saved.id, {}),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      appointments.create(customer, businessId, {
        staffMemberId: staff.id,
        serviceId: service.id,
        locationId: location.id,
        startsAt: offline.startsAt,
      }),
    ).rejects.toMatchObject({ status: 409 });
    const { id: discardedId, ...withoutId } = saved;
    void discardedId;
    await expect(
      db.appointment.create({
        data: {
          ...withoutId,
          requestedProducts: withoutId.requestedProducts ?? undefined,
          bookedServiceLines: withoutId.bookedServiceLines ?? undefined,
          customerId: null,
          businessCustomerId: null,
          startsAt: rescheduledAt,
          endsAt: monday.set({ hour: 11, minute: 30 }).toJSDate(),
        },
      }),
    ).rejects.toThrow();
    for (const status of [
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
    ] as const)
      await appointments.changeStatus(owner, businessId, saved.id, status);
    // No external payment provider is called. This is a manual POS ledger entry.
    const finance = new MonetizationService(
      prisma,
      new PermissionsService(prisma),
      {} as never,
      {} as never,
      {} as never,
    );
    // The new CRM snapshot must match the appointment, not just belong to its tenant.
    const otherProfile = await db.businessCustomer.create({
      data: { businessId, firstName: "Other", lastName: "Fixture" },
    });
    await expect(
      db.appointmentTicket.create({
        data: {
          businessId,
          appointmentId: saved.id,
          businessCustomerId: otherProfile.id,
          currency: service.currency,
          createdById: owner.id,
        },
      }),
    ).rejects.toThrow(/AppointmentTicket_appointment_customer_check/);
    const issued = await finance.createAppointmentTicket(
      owner,
      businessId,
      saved.id,
      [],
      service.currency,
    );
    expect(issued.ticket).toMatchObject({
      appointmentId: saved.id,
      businessCustomerId: profile.id,
      businessId,
      currency: service.currency,
    });
    expect(
      await finance.createAppointmentTicket(
        owner,
        businessId,
        saved.id,
        [],
        service.currency,
      ),
    ).toEqual(issued);
    const amount = new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency: service.currency,
    }).resolvedOptions().maximumFractionDigits;
    const minor = (100n * 10n ** BigInt(amount ?? 2)).toString();
    const requestId = randomUUID();
    const charge = await finance.collectAppointment(
      owner,
      businessId,
      saved.id,
      "POS",
      minor,
      requestId,
      false,
      service.currency,
    );
    expect(
      await finance.collectAppointment(
        owner,
        businessId,
        saved.id,
        "POS",
        minor,
        requestId,
        false,
        service.currency,
      ),
    ).toEqual(charge);
    expect(
      await finance.appointmentCollection(owner, businessId, saved.id),
    ).toMatchObject({ remainingMinor: "0", currency: service.currency });
    await expect(
      finance.appointmentCollection(customer, businessId, saved.id),
    ).rejects.toMatchObject({ status: 403 });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("delivers a standalone order once and links payment, cancellation and restocked returns", async () => {
  const key = randomUUID(),
    businessId = "pickup-" + key;
  const owner = {
    id: "owner-" + key,
    email: "owner-" + key + "@example.test",
    role: "BUSINESS_OWNER" as const,
  };
  const buyer = {
    id: "buyer-" + key,
    email: "buyer-" + key + "@example.test",
    role: "CUSTOMER" as const,
  };
  const other = {
    ...buyer,
    id: "other-" + key,
    email: "other-" + key + "@example.test",
  };
  const permissions = new PermissionsService(prisma);
  const finance = new MonetizationService(
    prisma,
    permissions,
    {} as never,
    {} as never,
    {} as never,
  );
  const orders = new ProductOrdersService(prisma, permissions, finance);
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    await db.user.createMany({
      data: [owner, buyer, other].map((user) => ({
        ...user,
        passwordHash: "integration-not-a-credential",
      })),
    });
    await db.business.create({
      data: {
        id: businessId,
        name: "Pickup",
        slug: businessId,
        isPublic: true,
        currency: "TRY",
      },
    });
    await db.businessMember.create({
      data: { businessId, userId: owner.id, role: "BUSINESS_OWNER" },
    });
    const { id: productId } = await db.catalogProduct.create({
      data: {
        businessId,
        name: "Care",
        sku: "SKU1",
        price: "12.55",
        currency: "TRY",
        unit: "UNIT",
        isPublic: true,
        stockQuantity: 5,
      },
    });
    const stock = async () =>
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: productId } })
      ).stockQuantity.toString();
    const input = {
      requestId: randomUUID(),
      currency: "TRY",
      products: [{ productId, quantity: 2, price: "12.55" }],
    };
    const [a, b] = await Promise.all([
      orders.place(buyer, businessId, input),
      orders.place(buyer, businessId, input),
    ]);
    expect(a.id).toEqual(b.id);
    expect(a.total).toBe("25.10");
    expect(await stock()).toBe("5");
    expect((await orders.list(other)).items).toHaveLength(0);
    await expect(orders.cancel(other, businessId, a.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      orders.place(buyer, businessId, {
        ...input,
        products: [{ productId, quantity: 1, price: "12.55" }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    await orders.cancel(buyer, businessId, a.id);
    await expect(orders.deliver(owner, businessId, a.id)).rejects.toMatchObject(
      { status: 409 },
    );
    const order = await orders.place(buyer, businessId, {
      ...input,
      requestId: randomUUID(),
    });
    await db.catalogProduct.update({
      where: { id: productId },
      data: { price: "13.00", revision: { increment: 1 } },
    });
    await expect(
      orders.deliver(owner, businessId, order.id),
    ).rejects.toMatchObject({ status: 409 });
    expect(await stock()).toBe("5");
    await db.catalogProduct.update({
      where: { id: productId },
      data: { price: "12.55", revision: { increment: 1 } },
    });
    const deliver = () => orders.deliver(owner, businessId, order.id);
    const [one, two] = await Promise.all([deliver(), deliver()]);
    const ticketId = one.ticketId!;
    expect(ticketId).toBeTruthy();
    expect(two.ticketId).toBe(ticketId);
    expect(await stock()).toBe("3");
    await expect(
      orders.cancel(buyer, businessId, order.id),
    ).rejects.toMatchObject({ status: 409 });
    const payment = await finance.collectAppointment(
      owner,
      businessId,
      ticketId,
      "POS",
      "2510",
      randomUUID(),
      true,
    );
    const refund = {
      requestId: randomUUID(),
      reason: "Returned unopened",
      restock: true,
      quantity: 2,
      allocations: [{ originalEntryId: payment.id, amountMinor: "2510" }],
    };
    const returned = () =>
      finance.returnTicketLine(owner, businessId, ticketId, 1, refund);
    expect(await returned()).toEqual(await returned());
    expect(await stock()).toBe("5");
    expect(
      (await orders.list(buyer)).items.find((row) => row.id === order.id),
    ).toMatchObject({
      status: "RETURNED",
      products: [{ returnedQuantity: 2 }],
    });

    // Orders record intent. Only one of two different receipts can take the last unit.
    await db.catalogProduct.update({
      where: { id: productId },
      data: { stockQuantity: 1, revision: { increment: 1 } },
    });
    const last = () =>
      orders.place(buyer, businessId, {
        ...input,
        requestId: randomUUID(),
        products: [{ productId, quantity: 1, price: "12.55" }],
      });
    const competing = [await last(), await last()];
    const attempts = await Promise.allSettled(
      competing.map((row) => orders.deliver(owner, businessId, row.id)),
    );
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((a) => a.status === "rejected")).toMatchObject([
      { reason: { status: 409 } },
    ]);
    expect(await stock()).toBe("0");
    const rows = await db.productOrder.findMany({
      where: { businessId, id: { in: competing.map((o) => o.id) } },
    });
    expect(
      rows.filter((row) => row.status === "DELIVERED" && row.ticketId),
    ).toHaveLength(1);
    expect(
      rows.filter((row) => row.status === "PENDING" && !row.ticketId),
    ).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("validates a mixed self-booking atomically and preserves its product request across a lost response", async () => {
  const key = randomUUID();
  const owner = {
    id: `booking-owner-${key}`,
    email: `booking-owner-${key}@example.test`,
    role: "BUSINESS_OWNER" as const,
  };
  const customer = {
    id: `booking-customer-${key}`,
    email: `booking-customer-${key}@example.test`,
    role: "CUSTOMER" as const,
  };
  const businessId = `booking-${key}`;
  const monday = DateTime.utc().plus({ weeks: 1 }).startOf("week");
  const startsAt = monday.set({ hour: 10 }).toJSDate();

  await db.user.createMany({
    data: [owner, customer].map((user) => ({
      ...user,
      passwordHash: "integration-not-a-credential",
    })),
  });
  await db.customer.create({ data: { userId: customer.id } });
  await db.business.create({
    data: {
      id: businessId,
      name: "Booking test",
      slug: businessId,
      timezone: "UTC",
      isPublic: true,
      status: "ACTIVE",
    },
  });
  await db.businessMember.create({
    data: { businessId, userId: owner.id, role: "BUSINESS_OWNER" },
  });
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
    data: { businessId, name: "Test", slug: "test" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "Test",
      slug: "test",
      price: "100",
      durationMinutes: 30,
    },
  });
  const location = await db.location.create({
    data: { businessId, name: "Test", address: "CI only", city: "Test" },
  });
  const staff = await db.staff.create({
    data: {
      businessId,
      firstName: "Test",
      lastName: "Staff",
      displayName: "Test Staff",
    },
  });
  await db.staffLocation.create({
    data: { businessId, staffId: staff.id, locationId: location.id },
  });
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

  const extra = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "Extra",
      slug: "extra",
      durationMinutes: 15,
      price: "25",
      currency: service.currency,
    },
  });
  await db.staffProfileService.create({
    data: { businessId, staffId: staff.id, serviceId: extra.id },
  });
  const product = await db.catalogProduct.create({
    data: {
      businessId,
      name: "Mask",
      sku: "MIXED",
      price: "12.55",
      currency: service.currency,
      unit: "UNIT",
      isPublic: true,
      stockQuantity: 1,
    },
  });
  const request = {
    bookForSelf: true,
    staffMemberId: staff.id,
    locationId: location.id,
    serviceId: service.id,
    additionalServiceIds: [extra.id],
    startsAt: startsAt.toISOString(),
    confirmedQuote: {
      price: "125.00",
      currency: service.currency,
      endsAt: new Date(startsAt.getTime() + 45 * 60000).toISOString(),
    },
  };
  const book = (quantity = 1, price = "12.55") =>
    appointments.create(customer, businessId, {
      ...request,
      requestedProducts: [{ productId: product.id, quantity, price }],
    });
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    await expect(book(2)).rejects.toMatchObject({ status: 409 });
    await expect(book(1, "9.00")).rejects.toMatchObject({ status: 409 });
    expect(await db.appointment.count({ where: { businessId } })).toBe(0);
    const attempts = await Promise.allSettled([book(), book()]);
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((a) => a.status === "rejected")).toMatchObject([
      { reason: { status: 409 } },
    ]);
    await expect(book()).rejects.toMatchObject({ status: 409 });
    const rows = await db.appointment.findMany({ where: { businessId } });
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.price.toFixed(2)).toBe("125.00");
    expect(row.endsAt.toISOString()).toBe(request.confirmedQuote.endsAt);
    expect(row).toMatchObject({
      staffId: staff.id,
      additionalServiceIds: [extra.id],
      requestedProducts: [
        { productId: product.id, quantity: 1, price: "12.55" },
      ],
      bookedServiceLines: [{ serviceId: service.id }, { serviceId: extra.id }],
    });
    await appointments.cancel(customer, businessId, row.id, {});
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: product.id } })
      ).stockQuantity.toString(),
    ).toBe("1");
    expect(await db.inventoryMovement.count({ where: { businessId } })).toBe(0);
  } finally {
    vi.unstubAllEnvs();
  }
});
