import "reflect-metadata";
import { EXPERT_CONSULTATION_NOTE } from "@beauty-platform/types";
import { randomUUID, randomBytes } from "node:crypto";
import {
  CampaignReferenceService,
  campaignReferenceHash,
} from "../src/growth/campaign-reference.service.js";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { APP_GUARD, Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { PrismaClient, type DayOfWeek } from "@prisma/client";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SharedBookingController } from "../src/discovery/shared-booking.controller.js";
import { SharedBookingService } from "../src/discovery/shared-booking.service.js";
import { SharedServiceService } from "../src/discovery/shared-service.service.js";
import { AppointmentsService } from "../src/appointments/appointments.service.js";
import { AppointmentsController } from "../src/appointments/appointments.controller.js";
import { AvailabilityService } from "../src/appointments/availability.service.js";
import { AuthGuard } from "../src/auth/auth.guard.js";
import { PermissionsService } from "../src/auth/permissions.service.js";
import { PRISMA_SERVICE } from "../src/database/database.tokens.js";
import type { PrismaService } from "../src/database/prisma.service.js";
import { IS_PUBLIC_KEY } from "../src/auth/auth.decorators.js";

const url =
  "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public";
if (process.env.STAGE32_TEST_DATABASE_URL !== url)
  throw new Error("Shared-booking tests require the disposable CI database");
const db = new PrismaClient({ datasourceUrl: url });
const key = randomUUID();
const businessId = `web-${key}`,
  otherId = `other-web-${key}`;
const userId = `buyer-${key}`,
  strangerId = `stranger-${key}`,
  ownerId = `owner-${key}`;
const day = DateTime.utc().plus({ days: 7 }).startOf("day");
const date = day.toISODate()!;
const startsAt = day.set({ hour: 10 }).toISO()!;
let serviceId: string, professionalId: string, locationId: string;
let app: NestFastifyApplication | undefined;
const jwt = new JwtService({
  secret: "synthetic-web-booking-access-at-least-32-characters",
});
const token = (id: string, role = "CUSTOMER") =>
  jwt.sign({ sub: id, email: `${id}@example.test`, role, type: "access" });
function request(
  method: "GET" | "POST" | "PATCH",
  path: string,
  actor: string | null = userId,
  payload?: unknown,
) {
  return app!.inject({
    method,
    url: path,
    headers: actor
      ? {
          authorization: `Bearer ${token(actor, actor === ownerId ? "BUSINESS_OWNER" : "CUSTOMER")}`,
        }
      : {},
    ...(payload ? { payload } : {}),
  });
}
const target = () => ({ businessId, serviceId, professionalId, locationId });
const body = () => ({
  idempotencyKey: randomUUID(),
  ...target(),
  startsAt,
  expectedPrice: "1700.25",
  expectedCurrency: "TRY",
  expectedDurationMinutes: 120,
});
const query = () => new URLSearchParams({ ...target(), date }).toString();

beforeAll(async () => {
  vi.stubEnv(
    "JWT_ACCESS_SECRET",
    "synthetic-web-booking-access-at-least-32-characters",
  );
  vi.stubEnv("ORZELL_EVERYWHERE_ENABLED", "true");
  vi.stubEnv("ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED", "true");
  for (const id of [userId, strangerId, ownerId])
    await db.user.create({
      data: {
        id,
        email: `${id}@example.test`,
        passwordHash: "fixture-not-a-credential",
        customer: { create: {} },
      },
    });
  await db.business.createMany({
    data: [
      {
        id: businessId,
        name: "Web booking fixture",
        slug: businessId,
        isPublic: true,
        status: "ACTIVE",
        timezone: "UTC",
      },
      {
        id: otherId,
        name: "Other tenant",
        slug: otherId,
        isPublic: true,
        status: "ACTIVE",
        timezone: "UTC",
      },
    ],
  });
  await db.businessMember.create({
    data: { businessId, userId: ownerId, role: "BUSINESS_OWNER" },
  });
  await db.businessSettings.create({
    data: {
      businessId,
      bookingEnabled: true,
      appointmentIntervalMinutes: 30,
      cancellationEnabled: true,
      cancellationWindowMinutes: 0,
    },
  });
  const category = await db.serviceCategory.create({
    data: { businessId, name: "Hair", slug: "hair" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "Balayage",
      slug: "balayage",
      price: "1500.00",
      durationMinutes: 90,
    },
  });
  serviceId = service.id;
  const location = await db.location.create({
    data: {
      businessId,
      name: "Salon",
      address: "Synthetic address",
      city: "Test city",
      timezone: "UTC",
    },
  });
  locationId = location.id;
  const staff = await db.staff.create({
    data: {
      businessId,
      firstName: "Test",
      lastName: "Stylist",
      displayName: "Stylist",
    },
  });
  professionalId = staff.id;
  await db.staffLocation.create({
    data: { businessId, staffId: professionalId, locationId },
  });
  await db.staffProfileService.create({
    data: {
      businessId,
      staffId: professionalId,
      serviceId,
      customPrice: "1700.25",
      customDurationMinutes: 120,
    },
  });
  const dayOfWeek = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ][day.weekday - 1] as DayOfWeek;
  await db.workingHour.create({
    data: {
      businessId,
      dayOfWeek,
      isOpen: true,
      openTime: "09:00",
      closeTime: "18:00",
    },
  });
  await db.staffWorkingHour.create({
    data: {
      businessId,
      staffId: professionalId,
      dayOfWeek,
      startTime: "09:00",
      endTime: "18:00",
    },
  });
  const database = db as unknown as PrismaService;
  const availability = new AvailabilityService(database);
  const appointments = new AppointmentsService(
    database,
    new PermissionsService(database),
    availability,
  );
  const module = await Test.createTestingModule({
    controllers: [SharedBookingController, AppointmentsController],
    providers: [
      SharedBookingService,
      SharedServiceService,
      { provide: PRISMA_SERVICE, useValue: db },
      { provide: AvailabilityService, useValue: availability },
      { provide: AppointmentsService, useValue: appointments },
      {
        provide: APP_GUARD,
        useValue: new AuthGuard(new Reflector(), jwt, database),
      },
    ],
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
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(async () => {
  await app?.close();
  await db.growthCampaignBooking.deleteMany({ where: { businessId } });
  await db.growthCampaignReference.deleteMany({ where: { businessId } });
  await db.growthCampaign.deleteMany({ where: { businessId } });
  await db.appointmentStatusHistory.deleteMany({ where: { businessId } });
  await db.appointment.deleteMany({ where: { businessId } });
  await db.staffWorkingHour.deleteMany({ where: { businessId } });
  await db.staffProfileService.deleteMany({ where: { businessId } });
  await db.staffLocation.deleteMany({ where: { businessId } });
  await db.staff.deleteMany({ where: { businessId } });
  await db.service.deleteMany({ where: { businessId } });
  await db.serviceCategory.deleteMany({ where: { businessId } });
  await db.business.deleteMany({
    where: { id: { in: [businessId, otherId] } },
  });
  await db.user.deleteMany({
    where: { id: { in: [userId, strangerId, ownerId] } },
  });
  await db.$disconnect();
  vi.unstubAllEnvs();
});

describe("Authenticated shared booking on real HTTP and PostgreSQL", () => {
  it("offers slots only for the configured pilot business and service", async () => {
    const flag = "ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED";
    const previous = process.env[flag];
    const path = `/discovery/shared-service/availability?${query()}`;
    try {
      vi.stubEnv(flag, `${businessId}/${serviceId}`);
      const allowed = await request("GET", path);
      expect(allowed.statusCode).toBe(200);
      expect(allowed.json()).toMatchObject({
        locationId: target().locationId,
        date,
      });
      expect(allowed.json().slots.length).toBeGreaterThan(0);

      for (const scope of [
        `${otherId}/${serviceId}`,
        `${businessId}/another-service`,
      ]) {
        vi.stubEnv(flag, scope);
        expect((await request("GET", path)).statusCode).toBe(404);
        const denied = await request(
          "POST",
          "/discovery/shared-service/bookings",
          userId,
          body(),
        );
        expect(denied.statusCode).toBe(404);
      }
      expect(await db.appointment.count({ where: { businessId } })).toBe(0);
    } finally {
      vi.stubEnv(flag, previous);
    }
  });
  it("requires authentication and rejects forged customer/photo/price fields", async () => {
    expect(
      (
        await request(
          "GET",
          `/discovery/shared-service/availability?${query()}`,
          null,
        )
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await request(
          "POST",
          "/discovery/shared-service/bookings",
          null,
          body(),
        )
      ).statusCode,
    ).toBe(401);
    for (const extra of [
      { customerId: "another-customer" },
      { resultId: "private-photo" },
      { requestsExpertConsultation: "true" },
      { requestsExpertConsultation: null },
      { customerNote: "private-photo" },
      { expectedPrice: "-1" },
    ])
      expect(
        (
          await request("POST", "/discovery/shared-service/bookings", userId, {
            ...body(),
            ...extra,
          })
        ).statusCode,
      ).toBe(400);
    for (const method of ["availability", "book", "mine", "cancel"] as const)
      expect(
        Reflect.getMetadata(
          IS_PUBLIC_KEY,
          SharedBookingController.prototype[method],
        ),
      ).not.toBe(true);
  });
  it("resolves current staff/location slots and rejects foreign or withdrawn records", async () => {
    const quote = await request(
      "GET",
      `/discovery/shared-service/availability?${query()}`,
    );
    expect(quote.statusCode).toBe(200);
    expect(quote.json().published.professionals[0].price).toBe("1700.25");
    expect(quote.json().slots).toContainEqual(
      expect.objectContaining({
        startsAt: day.set({ hour: 10 }).toISO()!.replace("+00:00", "Z"),
        staffId: professionalId,
      }),
    );
    for (const changed of [
      { businessId: otherId },
      { professionalId: "foreign-staff" },
      { locationId: "foreign-location" },
    ])
      expect(
        (
          await request(
            "GET",
            `/discovery/shared-service/availability?${new URLSearchParams({ ...target(), date, ...changed })}`,
          )
        ).statusCode,
      ).toBe(404);
    await db.business.update({
      where: { id: businessId },
      data: { isPublic: false },
    });
    expect(
      (
        await request(
          "POST",
          "/discovery/shared-service/bookings",
          userId,
          body(),
        )
      ).statusCode,
    ).toBe(404);
    await db.business.update({
      where: { id: businessId },
      data: { isPublic: true },
    });
    expect(await db.appointment.count({ where: { businessId } })).toBe(0);
  });
  it("rejects stale staff price, currency, duration and unavailable slots without writes", async () => {
    for (const changed of [
      { expectedPrice: "1500.00" },
      { expectedCurrency: "EUR" },
      { expectedDurationMinutes: 90 },
      { startsAt: day.set({ hour: 3 }).toISO()! },
    ])
      expect(
        (
          await request("POST", "/discovery/shared-service/bookings", userId, {
            ...body(),
            ...changed,
          })
        ).statusCode,
      ).toBe(409);
    await db.staffProfileService.update({
      where: { staffId_serviceId: { staffId: professionalId, serviceId } },
      data: { customPrice: "1800.00" },
    });
    expect(
      (
        await request(
          "POST",
          "/discovery/shared-service/bookings",
          userId,
          body(),
        )
      ).statusCode,
    ).toBe(409);
    await db.staffProfileService.update({
      where: { staffId_serviceId: { staffId: professionalId, serviceId } },
      data: { customPrice: "1700.25" },
    });
    expect(await db.appointment.count({ where: { businessId } })).toBe(0);
  });
  it("persists exactly one pending self-booking, exposes it to the business, and permits only owner cancellation", async () => {
    const inputs = [body(), body()].map((input) => ({
      ...input,
      requestsExpertConsultation: true,
    }));
    const attempts = await Promise.all(
      inputs.map((input) =>
        request("POST", "/discovery/shared-service/bookings", userId, input),
      ),
    );
    expect(attempts.map((response) => response.statusCode).sort()).toEqual([
      201, 409,
    ]);
    const created = attempts
      .find((response) => response.statusCode === 201)!
      .json();
    expect(created).toMatchObject({
      businessId,
      serviceId,
      professionalId,
      locationId,
      price: "1700.25",
      currency: "TRY",
      status: "PENDING",
      requestsExpertConsultation: true,
    });
    expect(created).not.toHaveProperty("customerNote");
    const winningInput =
      inputs[attempts.findIndex((response) => response.statusCode === 201)]!;
    const replay = await request(
      "POST",
      "/discovery/shared-service/bookings",
      userId,
      winningInput,
    );
    expect(replay.statusCode).toBe(201);
    expect(replay.json().id).toBe(created.id);
    expect(replay.json().requestsExpertConsultation).toBe(true);
    expect(
      (
        await request("POST", "/discovery/shared-service/bookings", userId, {
          ...winningInput,
          requestsExpertConsultation: false,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await request("POST", "/discovery/shared-service/bookings", userId, {
          ...winningInput,
          expectedPrice: "1700.24",
        })
      ).statusCode,
    ).toBe(409);
    expect(created).not.toHaveProperty("customer");
    expect(Date.parse(created.endsAt) - Date.parse(created.startsAt)).toBe(
      120 * 60_000,
    );
    expect(await db.appointment.count({ where: { businessId } })).toBe(1);
    await db.appointment.update({
      where: { id: created.id },
      data: { internalNote: "synthetic business-only note" },
    });
    const ownDetailPath = `/businesses/${businessId}/appointments/${created.id}`;
    const ownDetail = await request("GET", ownDetailPath, userId);
    expect(ownDetail.statusCode).toBe(200);
    expect(ownDetail.json()).toMatchObject({
      id: created.id,
      customerNote: EXPERT_CONSULTATION_NOTE,
    });
    expect(ownDetail.json()).not.toHaveProperty("internalNote");
    // Treat the explicit request as customer-owned: even the business owner
    // cannot erase it through a generic booking patch.
    expect(
      (
        await request("PATCH", ownDetailPath, ownerId, {
          customerNote: "synthetic replacement",
        })
      ).statusCode,
    ).toBe(403);
    // Rejection must not mutate the stored request or the independent note.
    expect(
      await db.appointment.findUnique({ where: { id: created.id } }),
    ).toMatchObject({
      customerNote: EXPERT_CONSULTATION_NOTE,
      internalNote: "synthetic business-only note",
    });
    expect((await request("GET", ownDetailPath, strangerId)).statusCode).toBe(
      404,
    );
    const ownBookings = await request(
      "GET",
      `/businesses/${businessId}/appointments`,
      userId,
    );
    expect(ownBookings.statusCode).toBe(200);
    expect(ownBookings.json()).toHaveLength(1);
    expect(ownBookings.json()[0]).not.toHaveProperty("internalNote");
    const business = await request(
      "GET",
      `/businesses/${businessId}/appointments`,
      ownerId,
    );
    expect(business.statusCode).toBe(200);
    expect(business.json()).toContainEqual(
      expect.objectContaining({
        id: created.id,
        status: "PENDING",
        customerNote: EXPERT_CONSULTATION_NOTE,
        internalNote: "synthetic business-only note",
      }),
    );
    const businessDay = await request(
      "GET",
      `/businesses/${businessId}/appointments/day?day=${date}`,
      ownerId,
    );
    expect(businessDay.statusCode).toBe(200);
    const dayVisit = businessDay
      .json()
      .items.find((item: { id: string }) => item.id === created.id);
    expect(dayVisit).toMatchObject({ requestsExpertConsultation: true });
    expect(dayVisit).not.toHaveProperty("customerNote");
    await db.business.update({
      where: { id: businessId },
      data: { isPublic: false },
    });
    const minePath = `/discovery/shared-service/bookings?businessId=${businessId}&serviceId=${serviceId}`;
    expect((await request("GET", minePath)).json().items).toContainEqual(
      expect.objectContaining({
        id: created.id,
        requestsExpertConsultation: true,
      }),
    );
    expect((await request("GET", minePath, strangerId)).json().items).toEqual(
      [],
    );
    expect((await request("GET", minePath, ownerId)).json().items).toEqual([]);
    expect(
      (
        await request(
          "POST",
          `/discovery/shared-service/bookings/${created.id}/cancel`,
          strangerId,
          { businessId },
        )
      ).statusCode,
    ).toBe(404);
    await db.businessSettings.update({
      where: { businessId },
      data: { cancellationEnabled: false },
    });
    expect(
      (
        await request(
          "POST",
          `/discovery/shared-service/bookings/${created.id}/cancel`,
          userId,
          { businessId },
        )
      ).statusCode,
    ).toBe(403);
    await db.businessSettings.update({
      where: { businessId },
      data: { cancellationEnabled: true },
    });
    const cancelled = await request(
      "POST",
      `/discovery/shared-service/bookings/${created.id}/cancel`,
      userId,
      { businessId },
    );
    expect(cancelled.statusCode, cancelled.body).toBe(201);
    const afterCancellation = await request(
      "POST",
      "/discovery/shared-service/bookings",
      userId,
      winningInput,
    );
    expect(afterCancellation.statusCode).toBe(201);
    expect(afterCancellation.json()).toMatchObject({
      id: created.id,
      status: "CANCELLED",
    });
    expect(await db.appointment.count({ where: { businessId } })).toBe(1);
    await db.idempotencyRecord.updateMany({
      where: {
        businessId,
        actorId: userId,
        operation: "ORZELL_SHARED_BOOKING_V1",
      },
      data: { expiresAt: new Date(0) },
    });
    expect(
      (
        await request(
          "POST",
          "/discovery/shared-service/bookings",
          userId,
          winningInput,
        )
      ).statusCode,
    ).toBe(409);
    expect(await db.appointment.count({ where: { businessId } })).toBe(1);
    expect(cancelled.json()).toMatchObject({
      id: created.id,
      status: "CANCELLED",
    });
    expect(
      (await db.appointment.findUnique({ where: { id: created.id } }))?.status,
    ).toBe("CANCELLED");
  });
  it("replays concurrent identical request keys as the same appointment", async () => {
    await db.business.update({
      where: { id: businessId },
      data: { isPublic: true },
    });
    const input = { ...body(), startsAt: day.set({ hour: 14 }).toISO()! };
    const results = await Promise.all([
      request("POST", "/discovery/shared-service/bookings", userId, input),
      request("POST", "/discovery/shared-service/bookings", userId, input),
    ]);
    expect(
      results.map((result) => result.statusCode),
      results
        .filter((r) => r.statusCode !== 201)
        .map((r) => r.body)
        .join(" "),
    ).toEqual([201, 201]);
    expect(results[0]!.json().id).toBe(results[1]!.json().id);
    const id = results[0]!.json().id;
    const path = `/businesses/${businessId}/appointments/${id}`;
    expect(results[0]!.json()).not.toHaveProperty("requestsExpertConsultation");
    expect(
      (
        await request("PATCH", path, ownerId, {
          customerNote: EXPERT_CONSULTATION_NOTE,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await request("PATCH", path, ownerId, {
          customerNote: "ordinary synthetic booking note",
        })
      ).statusCode,
    ).toBe(200);
    expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
      customerNote: "ordinary synthetic booking note",
    });
    expect(await db.appointment.count({ where: { businessId } })).toBe(2);
    expect(
      await db.idempotencyRecord.count({
        where: { businessId, operation: "ORZELL_SHARED_BOOKING_V1" },
      }),
    ).toBe(2);
  });
  it("binds only consented bookings to a live exact campaign, and never restores withdrawn linkage on replay", async () => {
    vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "true");
    const campaign = await db.growthCampaign.create({
      data: {
        businessId,
        marketId: "fixture",
        name: "Synthetic campaign",
        status: "ACTIVE",
        audienceRules: {},
        channels: ["SOCIAL"],
      },
    });
    const reference = randomBytes(32).toString("base64url");
    await db.growthCampaignReference.create({
      data: {
        businessId,
        campaignId: campaign.id,
        serviceId,
        tokenHash: campaignReferenceHash(reference),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    const input = { ...body(), startsAt: day.set({ hour: 16 }).toISO()! };
    const fields = {
      campaignReference: reference,
      campaignConsent: "CAMPAIGN_MEASUREMENT_V1",
    };
    const missingConsent = await request(
      "POST",
      "/discovery/shared-service/bookings",
      userId,
      { ...input, campaignReference: reference },
    );
    expect(missingConsent.statusCode).toBe(400);
    const invalid = await request(
      "POST",
      "/discovery/shared-service/bookings",
      userId,
      {
        ...input,
        ...fields,
        campaignReference: randomBytes(32).toString("base64url"),
      },
    );
    expect(invalid.statusCode).toBe(404);
    expect(
      await db.growthCampaignBooking.count({ where: { businessId } }),
    ).toBe(0);
    const created = await request(
      "POST",
      "/discovery/shared-service/bookings",
      userId,
      { ...input, ...fields },
    );
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    const replay = await request(
      "POST",
      "/discovery/shared-service/bookings",
      userId,
      { ...input, ...fields },
    );
    expect(replay.statusCode).toBe(201);
    expect(replay.json().id).toBe(id);
    expect(
      await db.growthCampaignBooking.findUnique({
        where: { appointmentId: id },
      }),
    ).toMatchObject({
      businessId,
      campaignId: campaign.id,
      consentVersion: fields.campaignConsent,
    });
    expect(
      await db.growthCampaignBooking.count({ where: { businessId } }),
    ).toBe(1);
    const database = db as unknown as PrismaService;
    const links = new CampaignReferenceService(
      database,
      new PermissionsService(database),
    );
    await expect(
      links.withdraw(
        { id: strangerId, role: "CUSTOMER" } as never,
        businessId,
        id,
      ),
    ).rejects.toThrow("Appointment not found");
    await links.withdraw(
      { id: userId, role: "CUSTOMER" } as never,
      businessId,
      id,
    );
    expect(
      (
        await request("POST", "/discovery/shared-service/bookings", userId, {
          ...input,
          ...fields,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      await db.growthCampaignBooking.count({ where: { businessId } }),
    ).toBe(0);
    expect(await db.appointment.findUnique({ where: { id } })).not.toBeNull();
    vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "false");
  });
  it("distinguishes exhausted transaction retries from an occupied slot without keeping a receipt", async () => {
    const input = { ...body(), startsAt: day.set({ hour: 12 }).toISO()! };
    const counts = () =>
      Promise.all([
        db.appointment.count({ where: { businessId } }),
        db.idempotencyRecord.count({ where: { businessId } }),
      ]);
    const before = await counts();
    const calculate = vi
      .spyOn(app!.get<AvailabilityService>(AvailabilityService), "calculate")
      .mockRejectedValue(
        Object.assign(new Error("serialization abort"), { code: "P2034" }),
      );
    try {
      const result = await request(
        "POST",
        "/discovery/shared-service/bookings",
        userId,
        input,
      );
      expect(result.statusCode).toBe(409);
      expect(result.json().code).toBe("BOOKING_TRANSACTION_CONFLICT");
      expect(calculate).toHaveBeenCalledTimes(3);
      expect(await counts()).toEqual(before);
    } finally {
      calculate.mockRestore();
    }
  });
  it("recovers concurrent identical requests after a serialization abort inside a shared booking", async () => {
    const input = body();
    const before = await db.appointment.count({ where: { businessId } });
    const calculate = vi
      .spyOn(app!.get<AvailabilityService>(AvailabilityService), "calculate")
      .mockRejectedValueOnce(
        Object.assign(new Error("serialization abort"), { code: "P2034" }),
      );
    try {
      const send = () =>
        request("POST", "/discovery/shared-service/bookings", userId, input);
      const [first, concurrent] = await Promise.all([send(), send()]);
      expect(first.statusCode, first.body).toBe(201);
      expect(concurrent.statusCode, concurrent.body).toBe(201);
      expect(concurrent.json().id).toBe(first.json().id);
      expect(calculate.mock.calls.length).toBeGreaterThanOrEqual(2);
      const replay = await send();
      expect(replay.statusCode).toBe(201);
      expect(replay.json().id).toBe(first.json().id);
      expect(await db.appointment.count({ where: { businessId } })).toBe(
        before + 1,
      );
    } finally {
      calculate.mockRestore();
    }
  });
  it("keeps the web write flow disabled independently of public discovery", async () => {
    vi.stubEnv("ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED", "false");
    expect(
      (
        await request(
          "GET",
          `/discovery/shared-service/availability?${query()}`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await request(
          "POST",
          "/discovery/shared-service/bookings",
          userId,
          body(),
        )
      ).statusCode,
    ).toBe(404);
    vi.stubEnv("ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED", "true");
  });
  it("quotes per-unit staff prices, rejects stale totals and stores counted service lines", async () => {
    const params = new URLSearchParams({
      date: day.plus({ days: 7 }).toISODate()!,
      serviceId,
      staffMemberId: professionalId,
      locationId,
    });
    const path = "/businesses/" + businessId;
    const quotes = (units: string) =>
      request(
        "GET",
        path +
          "/availability?" +
          params.toString() +
          "&serviceQuantities=" +
          encodeURIComponent(units),
      );
    for (const bad of ["0", "2,3", "1000", "1.5", "50"])
      expect((await quotes(bad)).statusCode).toBe(400);
    await db.service.update({
      where: { id: serviceId },
      data: {
        serviceGroup: "Kaynak",
        subgroup: "Mikro kaynak",
        series: "Gold",
        modelName: "Doğal",
        measure: "adet · 50–65 cm",
        name: "Kaynak · Mikro kaynak · Gold · Doğal · adet · 50–65 cm",
      },
    });
    const slots = await quotes("50");
    expect(slots.statusCode).toBe(200);
    const slot = slots.json()[0];
    expect(Number(slot.quote.price)).toBe(85012.5);
    const payload = {
      locationId,
      serviceId,
      staffMemberId: professionalId,
      bookForSelf: true,
      startsAt: slot.startsAt,
      serviceQuantities: "50",
      confirmedQuote: { ...slot.quote, endsAt: slot.endsAt },
    };
    expect(
      (
        await request("POST", path + "/appointments", userId, {
          ...payload,
          serviceQuantities: "51",
        })
      ).statusCode,
    ).toBe(409);
    const response = await request(
      "POST",
      path + "/appointments",
      userId,
      payload,
    );
    expect(response.statusCode).toBe(201);
    const row = await db.appointment.findFirstOrThrow({
      where: { businessId, startsAt: new Date(slot.startsAt) },
    });
    expect(row.price.toFixed(2)).toBe("85012.50");
    expect(row.bookedServiceLines).toEqual([
      expect.objectContaining({ serviceId, quantity: 50, price: "1700.25" }),
    ]);

    const webDate = day.plus({ days: 14 }).toISODate()!;
    const query = new URLSearchParams({
      ...target(),
      date: webDate,
      serviceQuantities: "50",
    });
    const web = await request(
      "GET",
      "/discovery/shared-service/availability?" + query,
    );
    expect(web.statusCode, web.body).toBe(200);
    const published = web.json().published;
    expect(published.service.measure).toBe("adet · 50–65 cm");
    expect(published.professionals[0].price).toBe("85012.50");
    const input = {
      ...body(),
      startsAt: web.json().slots[0].startsAt,
      serviceQuantities: "50",
      expectedPrice: "85012.50",
    };
    const send = (data: typeof input) =>
      request("POST", "/discovery/shared-service/bookings", userId, data);
    expect((await send({ ...input, serviceQuantities: "51" })).statusCode).toBe(
      409,
    );
    const booked = await send(input);
    expect(booked.statusCode, booked.body).toBe(201);
    expect((await send(input)).json().id).toBe(booked.json().id);
    expect((await send({ ...input, serviceQuantities: "49" })).statusCode).toBe(
      409,
    );
    expect(
      (
        await db.appointment.findUniqueOrThrow({
          where: { id: booked.json().id },
        })
      ).bookedServiceLines,
    ).toEqual(row.bookedServiceLines);
  });
});
