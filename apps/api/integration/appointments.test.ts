import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { DateTime } from "luxon";
import { afterAll, expect, it } from "vitest";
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
});
