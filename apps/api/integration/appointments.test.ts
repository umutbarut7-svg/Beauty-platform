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
const appointments = new AppointmentsService(
  prisma,
  new PermissionsService(prisma),
  new AvailabilityService(prisma),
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
  });
  expect(created).toMatchObject({ businessId, startsAt, status: "PENDING" });
  const rescheduled = await appointments.update(owner, businessId, created.id, {
    staffMemberId: staff.id,
    startsAt: rescheduledAt.toISOString(),
  });
  expect(rescheduled).toMatchObject({
    startsAt: rescheduledAt,
    status: "PENDING",
  });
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
