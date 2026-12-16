import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient, type DayOfWeek } from "@prisma/client";
import {
  businessGrowth,
  businessCustomers,
  customerDemand,
  customerPanel,
  discoveryCategories,
  type DiscoverySearchResponse,
  MvpApiClient,
  serviceMatch,
} from "@beauty-platform/types";
import { hash } from "bcryptjs";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Discovery acceptance requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("connects published service discovery, consented demand and observed growth metrics through the full API", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const owner = await db.user.create({
    data: {
      email: "growth-owner-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const outsider = await db.user.create({
    data: {
      email: "growth-other-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const city = "city-" + key;
  const serviceName = "care-" + key;
  const business = await db.business.create({
    data: {
      name: "Synthetic growth salon",
      slug: "growth-" + key,
      city,
      isPublic: false,
      isVerified: true,
      timezone: "UTC",
    },
  });
  const other = await db.business.create({
    data: {
      name: "Synthetic unverified salon",
      slug: "growth-other-" + key,
      city,
      isPublic: true,
      isVerified: false,
    },
  });
  await db.businessMember.createMany({
    data: [
      { businessId: business.id, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: other.id, userId: outsider.id, role: "BUSINESS_OWNER" },
    ],
  });
  const sector = await db.platformCategory.create({
    data: {
      key: "ci-sector-" + key,
      name: "CI Wellness",
      capabilities: { create: [{ capability: "BOOKING" }] },
      subcategories: {
        create: [
          { key: "movement", name: "CI Movement" },
          { key: "archived", name: "CI Archived", isActive: false },
        ],
      },
    },
    include: { subcategories: true },
  });
  const movement = sector.subcategories.find(({ key }) => key === "movement")!;
  const serviceType = await db.platformServiceType.create({
    data: {
      categoryId: sector.id,
      subcategoryId: movement.id,
      key: "guided",
      name: "CI Guided Session",
    },
  });
  const catalogue = async (businessId: string) => {
    const category = await db.serviceCategory.create({
      data: { businessId, name: "CI care", slug: "ci-care" },
    });
    return db.service.create({
      data: {
        businessId,
        categoryId: category.id,
        name: serviceName,
        slug: "ci-service",
        durationMinutes: 30,
        price: "100",
        currency: "TRY",
        ...(businessId === business.id
          ? {
              platformCategoryId: sector.id,
              platformSubcategoryId: movement.id,
              platformServiceTypeId: serviceType.id,
            }
          : {}),
      },
    });
  };
  const service = await catalogue(business.id);
  const otherService = await catalogue(other.id);
  const staff = await db.staff.create({
    data: {
      businessId: business.id,
      firstName: "CI",
      lastName: "Professional",
      displayName: "CI Professional",
    },
  });
  const location = await db.location.create({
    data: {
      businessId: business.id,
      name: "CI salon",
      address: "CI only",
      city,
      timezone: "UTC",
    },
  });
  await db.staffLocation.create({
    data: {
      businessId: business.id,
      staffId: staff.id,
      locationId: location.id,
    },
  });
  await db.staffProfileService.create({
    data: { businessId: business.id, staffId: staff.id, serviceId: service.id },
  });
  const recurring = await db.businessCustomer.create({
    data: { businessId: business.id, firstName: "Repeat", lastName: "CI" },
  });
  const first = await db.businessCustomer.create({
    data: { businessId: business.id, firstName: "First", lastName: "CI" },
  });
  const foreignCustomer = await db.businessCustomer.create({
    data: { businessId: other.id, firstName: "Foreign", lastName: "CI" },
  });
  const now = Date.now();
  const ago = (days: number) => new Date(now - days * 86400000);
  await db.appointment.createMany({
    data: [
      {
        businessId: business.id,
        businessCustomerId: recurring.id,
        serviceId: service.id,
        days: 45,
      },
      {
        businessId: business.id,
        businessCustomerId: recurring.id,
        serviceId: service.id,
        days: 12,
      },
      {
        businessId: business.id,
        businessCustomerId: first.id,
        serviceId: service.id,
        days: 5,
      },
      {
        businessId: other.id,
        businessCustomerId: foreignCustomer.id,
        serviceId: otherService.id,
        days: 5,
      },
    ].map(({ days, ...scope }) => ({
      ...scope,
      startsAt: ago(days + 0.1),
      endsAt: ago(days),
      createdAt: ago(days + 1),
      completedAt: ago(days),
      status: "COMPLETED" as const,
      price: "100",
      currency: "TRY",
    })),
  });
  await db.attributionTouch.createMany({
    data: [
      { businessId: business.id, source: "instagram", subjectId: recurring.id },
      { businessId: business.id, source: "instagram", subjectId: recurring.id },
      { businessId: business.id, source: "facebook", subjectId: first.id },
      {
        businessId: other.id,
        source: "instagram",
        subjectId: foreignCustomer.id,
      },
    ].map((row, index) => ({
      ...row,
      marketId: "CI",
      touchId: key + "-" + index,
      model: "LAST_TOUCH",
      occurredAt: ago(2),
    })),
  });

  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("AI_MAX_ESTIMATED_COST_MICROS", "0");
  vi.stubEnv("ORZELL_EVERYWHERE_ENABLED", "true");
  vi.stubEnv("ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED", "false");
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
    const base = await app.getUrl();
    const manager = new MvpApiClient(base);
    const foreign = new MvpApiClient(base);
    const customer = new MvpApiClient(base);
    const stranger = new MvpApiClient(base);
    const anonymous = new MvpApiClient(base);
    await manager.signIn("login", owner.email, password);
    await foreign.signIn("login", outsider.email, password);
    const account = await customer.signIn(
      "register",
      "growth-customer-" + key + "@example.test",
      password,
    );
    await stranger.signIn(
      "register",
      "growth-stranger-" + key + "@example.test",
      password,
    );

    const anonymousCategories = await anonymous.request<unknown[]>(
      "/categories/discovery",
    );
    expect(
      anonymousCategories.find(
        (row) =>
          typeof row === "object" &&
          row !== null &&
          "id" in row &&
          row.id === sector.id,
      ),
    ).toEqual({
      id: sector.id,
      name: sector.name,
      subcategories: [{ id: movement.id, name: movement.name }],
      serviceTypes: [
        {
          id: serviceType.id,
          name: serviceType.name,
          subcategoryId: movement.id,
        },
      ],
    });
    const query = discoveryCategories.discoveryQueryParams("service", "", {
      id: serviceType.id,
      label: serviceType.name,
      field: "serviceTypeId",
    });
    query.set("city", city);
    const filteredPath = "/discovery/services?" + query;
    expect(
      (await anonymous.request<DiscoverySearchResponse>(filteredPath)).items,
    ).toEqual([]);

    const input = { service: serviceName, city, verifiedOnly: true };
    expect(await serviceMatch.readServiceMatches(anonymous, input)).toEqual({
      items: [],
      nextCursor: null,
      noMatch: true,
    });
    await expect(
      anonymous.request(
        "/discovery/shared-service?" +
          new URLSearchParams({
            businessId: business.id,
            serviceId: service.id,
          }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      customerDemand.createDemand(customer, serviceName, city, false, true),
    ).rejects.toThrow();
    await expect(customerDemand.readDemands(anonymous)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      customerDemand.createDemand(manager, serviceName, city, true, true),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      customer.request("/discovery/result-demands", "POST", {
        service: serviceName,
        city,
        consent: false,
      }),
    ).rejects.toMatchObject({ status: 400 });
    const demand = await customerDemand.createDemand(
      customer,
      serviceName,
      city,
      true,
      true,
    );
    expect(
      await customerDemand.createDemand(
        customer,
        serviceName,
        city,
        true,
        true,
      ),
    ).toBe(demand);
    expect(await customerDemand.readDemands(stranger)).toEqual([]);
    expect(await customerDemand.checkDemand(customer, demand)).toEqual([]);
    await expect(
      customerDemand.checkDemand(stranger, demand),
    ).rejects.toMatchObject({ status: 404 });

    await db.business.update({
      where: { id: business.id },
      data: { isPublic: true },
    });
    const matched = await serviceMatch.readServiceMatches(anonymous, input);
    expect(matched.noMatch).toBe(false);
    expect(matched.items).toEqual([
      expect.objectContaining({
        businessId: business.id,
        verified: true,
        services: [
          expect.objectContaining({ id: service.id, currency: "TRY" }),
        ],
      }),
    ]);
    const match = matched.items[0];
    if (!match) throw new Error("Missing published match");
    const publication = await serviceMatch.readMatchPublication(
      anonymous,
      match,
      service.id,
    );
    expect(publication.professionals).toEqual([
      expect.objectContaining({ id: staff.id }),
    ]);
    expect(publication.locations).toEqual([
      expect.objectContaining({ id: location.id }),
    ]);
    expect(serviceMatch.matchBookingPath(publication, staff.id)).toContain(
      "professionalId=" + staff.id,
    );
    expect(() =>
      serviceMatch.matchBookingPath(publication, other.id),
    ).toThrow();
    const recovery = await db.businessCustomer.create({
      data: {
        businessId: business.id,
        firstName: "Eligible",
        marketingConsent: true,
        emailConsent: true,
      },
    });
    await db.appointment.create({
      data: {
        businessId: business.id,
        businessCustomerId: recovery.id,
        serviceId: service.id,
        status: "COMPLETED",
        startsAt: ago(75.1),
        endsAt: ago(75),
        createdAt: ago(76),
        completedAt: ago(75),
        price: "100",
        currency: "TRY",
      },
    });
    expect(
      await businessCustomers.readRecoveryCandidates(manager, business.id),
    ).toEqual({
      items: [
        {
          id: recovery.id,
          name: "Eligible",
          serviceName,
          lastVisitAt: ago(75).toISOString(),
        },
      ],
      hasMore: false,
    });
    await expect(
      businessCustomers.readRecoveryCandidates(foreign, business.id),
    ).rejects.toMatchObject({ status: 403 });
    await db.businessCustomer.update({
      where: { id: recovery.id },
      data: { marketingConsent: false },
    });
    expect(
      await businessCustomers.readRecoveryCandidates(manager, business.id),
    ).toEqual({ items: [], hasMore: false });

    const dashboard = await businessGrowth.readGrowthDashboard(
      manager,
      business.id,
    );
    expect(dashboard.bookings).toMatchObject({
      bookings: "2",
      customers: "2",
      firstObservedCustomers: "1",
    });
    expect(dashboard.retention).toMatchObject({
      cohort: 1,
      returned: 1,
      notReturnedInWindow: 0,
    });
    expect(dashboard.cohort).toMatchObject({
      total: "2",
      completed: "2",
      unresolved: "0",
    });
    expect(dashboard.attribution.sources).toEqual([
      { source: "instagram", touches: 2 },
      { source: "facebook", touches: 1 },
    ]);
    expect(dashboard.attribution.identifiedSubjectsBySource).toEqual(
      expect.arrayContaining([
        { source: "instagram", subjects: "1" },
        { source: "facebook", subjects: "1" },
      ]),
    );
    await expect(
      businessGrowth.readGrowthDashboard(foreign, business.id),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      businessGrowth.readGrowthDashboard(customer, business.id),
    ).rejects.toMatchObject({ status: 403 });
    const otherDashboard = await businessGrowth.readGrowthDashboard(
      foreign,
      other.id,
    );
    expect(otherDashboard.bookings).toMatchObject({
      bookings: "1",
      customers: "1",
    });
    // A verified business can employ an unrelated or inactive specialist.
    // An exact catalogue match must prove the active service assignment.
    const unrelated = await db.staff.create({
      data: {
        businessId: business.id,
        firstName: "CI",
        lastName: "Unrelated",
        displayName: "CI Unrelated",
      },
    });
    const unrelatedService = await db.service.create({
      data: {
        businessId: business.id,
        categoryId: service.categoryId,
        name: "Unrelated CI",
        slug: "ci-unrelated",
        price: "50",
        durationMinutes: 30,
        currency: "TRY",
      },
    });
    await db.staffProfileService.create({
      data: {
        businessId: business.id,
        staffId: unrelated.id,
        serviceId: unrelatedService.id,
      },
    });
    await db.service.create({
      data: {
        businessId: business.id,
        categoryId: service.categoryId,
        name: "Unassigned CI",
        slug: "ci-unassigned",
        price: "50",
        durationMinutes: 30,
        currency: "TRY",
        platformCategoryId: sector.id,
        platformSubcategoryId: movement.id,
        platformServiceTypeId: serviceType.id,
      },
    });
    const filtered =
      await anonymous.request<DiscoverySearchResponse>(filteredPath);
    expect(filtered.items).toEqual([
      expect.objectContaining({
        businessId: business.id,
        services: [
          expect.objectContaining({ id: service.id, currency: "TRY" }),
        ],
      }),
    ]);
    const sectorMatch = filtered.items[0];
    if (!sectorMatch) throw new Error("Missing published sector match");
    expect(sectorMatch.professionals.map(({ id }) => id)).toEqual([staff.id]);
    expect(
      (
        await anonymous.request<DiscoverySearchResponse>(
          "/discovery/professionals?" +
            new URLSearchParams({
              city,
              serviceTypeId: serviceType.id,
              professionalId: unrelated.id,
              verifiedOnly: "true",
            }),
        )
      ).items,
    ).toEqual([]);
    await db.platformServiceType.update({
      where: { id: serviceType.id },
      data: { isActive: false },
    });
    expect(
      (await anonymous.request<DiscoverySearchResponse>(filteredPath)).items,
    ).toEqual([]);
    await db.platformServiceType.update({
      where: { id: serviceType.id },
      data: { isActive: true },
    });
    await db.staffProfileService.update({
      where: {
        staffId_serviceId: { staffId: staff.id, serviceId: service.id },
      },
      data: { isActive: false },
    });
    expect(
      (await anonymous.request<DiscoverySearchResponse>(filteredPath)).items,
    ).toEqual([]);
    await db.staffProfileService.update({
      where: {
        staffId_serviceId: { staffId: staff.id, serviceId: service.id },
      },
      data: { isActive: true },
    });
    const discovered = await serviceMatch.readMatchPublication(
      anonymous,
      { ...sectorMatch, services: [...sectorMatch.services] },
      service.id,
    );
    const landing = new URL(
      serviceMatch.matchBookingPath(discovered, staff.id),
      "https://example.test",
    );
    expect(landing.pathname).toBe("/discover/service");
    const target = {
      businessId: landing.searchParams.get("businessId")!,
      serviceId: landing.searchParams.get("serviceId")!,
      professionalId: landing.searchParams.get("professionalId")!,
      locationId: location.id,
    };
    const future = new Date(Date.now() + 7 * 86_400_000);
    const days: DayOfWeek[] = [
      "SUNDAY",
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY",
    ];
    const dayOfWeek = days[future.getUTCDay()]!;
    await db.businessSettings.create({
      data: {
        businessId: business.id,
        bookingEnabled: true,
        appointmentIntervalMinutes: 30,
      },
    });
    await db.workingHour.create({
      data: {
        businessId: business.id,
        dayOfWeek,
        isOpen: true,
        openTime: "09:00",
        closeTime: "18:00",
      },
    });
    await db.staffWorkingHour.create({
      data: {
        businessId: business.id,
        staffId: staff.id,
        dayOfWeek,
        startTime: "09:00",
        endTime: "18:00",
      },
    });
    const tomorrow = new Date(Date.now() + 86_400_000);
    tomorrow.setUTCHours(9, 0, 0, 0);
    const openingDay = days[tomorrow.getUTCDay()]!;
    await db.workingHour.create({
      data: {
        businessId: business.id,
        dayOfWeek: openingDay,
        isOpen: true,
        openTime: "09:00",
        closeTime: "09:30",
      },
    });
    await db.staffWorkingHour.create({
      data: {
        businessId: business.id,
        staffId: staff.id,
        dayOfWeek: openingDay,
        startTime: "09:00",
        endTime: "09:30",
      },
    });
    const blocking = await db.appointment.create({
      data: {
        businessId: business.id,
        businessCustomerId: first.id,
        serviceId: service.id,
        staffId: staff.id,
        locationId: location.id,
        status: "CONFIRMED",
        startsAt: tomorrow,
        endsAt: new Date(tomorrow.getTime() + 1_800_000),
        price: "100",
        currency: "TRY",
      },
    });
    // Disable today's schedule as the test must see only tomorrow's opening.
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    await db.staffTimeOff.create({
      data: {
        businessId: business.id,
        staffId: staff.id,
        startsAt: todayStart,
        endsAt: new Date(todayStart.getTime() + 86_400_000),
      },
    });
    expect(await customerDemand.checkDemand(customer, demand)).toEqual([]);
    expect(
      await manager.request(
        `/businesses/${business.id}/appointments/${blocking.id}/cancel`,
        "POST",
        { reason: "Synthetic demand acceptance" },
      ),
    ).toMatchObject({ id: blocking.id, status: "CANCELLED" });
    expect(await customerDemand.checkDemand(customer, demand)).toEqual([
      expect.objectContaining({ businessId: business.id }),
    ]);
    expect(await customerDemand.checkDemand(customer, demand)).toHaveLength(1);
    const signals = await db.marketplaceDemandSignal.findMany({
      where: {
        sourceEntityType: "CUSTOMER_RESULT_DEMAND",
        sourceEntityId: demand,
      },
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      businessId: business.id,
      evidence: {},
      signalType: "UNFULFILLED_DEMAND",
    });
    expect(await customerDemand.readDemands(customer)).toEqual([
      expect.objectContaining({ id: demand, status: "OPTIONS_FOUND" }),
    ]);
    await customerDemand.stopDemand(customer, demand);
    expect(
      await customerDemand.createDemand(
        customer,
        serviceName,
        city,
        true,
        true,
      ),
    ).toBe(demand);
    expect(
      await db.customerResultDemand.findUniqueOrThrow({
        where: { id: demand },
      }),
    ).toMatchObject({ ownerId: account.id, autoCheckAt: null });
    await expect(
      customerDemand.stopDemand(stranger, demand, true),
    ).rejects.toMatchObject({ status: 404 });
    await customerDemand.stopDemand(customer, demand, true);
    expect(await customerDemand.readDemands(customer)).toEqual([]);
    expect(
      await db.marketplaceDemandSignal.count({
        where: {
          sourceEntityType: "CUSTOMER_RESULT_DEMAND",
          sourceEntityId: demand,
        },
      }),
    ).toBe(0);

    const availability =
      "/discovery/shared-service/availability?" +
      new URLSearchParams({
        ...target,
        date: future.toISOString().slice(0, 10),
      });
    await expect(customer.request(availability)).rejects.toMatchObject({
      status: 404,
    });
    vi.stubEnv(
      "ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED",
      business.id + "/" + service.id,
    );
    const quote = await customer.request<{
      slots: Array<{ startsAt: string }>;
    }>(availability);
    const slot = quote.slots[0];
    if (!slot) throw new Error("Missing scoped booking slot");
    const bookingInput = {
      ...target,
      idempotencyKey: randomUUID(),
      startsAt: slot.startsAt,
      expectedPrice: "100",
      expectedCurrency: "TRY",
      expectedDurationMinutes: 30,
    };
    const bookingEndpoint = "/discovery/shared-service/bookings";
    await expect(
      anonymous.request(bookingEndpoint, "POST", bookingInput),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      customer.request(bookingEndpoint, "POST", bookingInput),
    ).rejects.toMatchObject({ status: 403 });
    await db.tenantCategoryConfiguration.create({
      data: {
        businessId: business.id,
        categoryId: sector.id,
        enabled: true,
      },
    });
    const receipt = await customer.request<{ id: string }>(
      bookingEndpoint,
      "POST",
      bookingInput,
    );
    expect(receipt).toMatchObject({
      ...target,
      status: "PENDING",
      currency: "TRY",
    });
    expect(
      await customer.request(bookingEndpoint, "POST", bookingInput),
    ).toEqual(receipt);
    const list = "/businesses/" + business.id + "/appointments";
    expect(await manager.request(list)).toContainEqual(
      expect.objectContaining({ id: receipt.id }),
    );
    await expect(foreign.request(list)).rejects.toMatchObject({ status: 403 });

    vi.stubEnv("STAGE33_MVP_ENABLED", "true");
    const url =
      "/mvp/v1/customer/businesses/" +
      business.id +
      "/appointments/" +
      receipt.id +
      "/staff-rating";
    const rate = (client: MvpApiClient, score = 5, staffId = staff.id) =>
      client.request(url, "POST", { score, staffId });
    await expect(rate(customer)).rejects.toMatchObject({ status: 409 });
    await db.appointment.update({
      where: { id: receipt.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    await expect(rate(stranger)).rejects.toMatchObject({ status: 409 });
    await expect(rate(customer, 4, "wrong")).rejects.toMatchObject({
      status: 409,
    });
    await expect(rate(customer, 6)).rejects.toMatchObject({ status: 400 });
    const scores = await Promise.all([rate(customer), rate(customer)]);
    expect(scores[0]).toEqual(scores[1]);
    expect(scores[0]).toMatchObject({
      appointmentId: receipt.id,
      score: 5,
      staffId: staff.id,
    });
    await expect(rate(customer, 1)).rejects.toMatchObject({ status: 409 });
    const history = await customerPanel.readOwnBookings(customer, account.id);
    expect(history.items.find((x) => x.id === receipt.id)).toMatchObject({
      staffScore: 5,
      staffId: staff.id,
    });
    const staffPath = "/businesses/" + business.id + "/staff/" + staff.id;
    const portfolioLinks = ["https://www.instagram.com/p/Example123/"];
    await expect(
      manager.request(staffPath, "PATCH", { portfolioLinks }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      foreign.request(staffPath, "PATCH", {
        portfolioLinks,
        publicationApproved: true,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await manager.request(staffPath, "PATCH", {
      portfolioLinks,
      publicationApproved: true,
    });
    const rated = await anonymous.request<DiscoverySearchResponse>(
      "/discovery/professionals?professionalId=" + staff.id,
    );
    expect(
      rated.items
        .find((x) => x.businessId === business.id)
        ?.professionals.find((x) => x.id === staff.id)?.staffRating,
    ).toEqual({ average: 5, count: 1 });
    const publicStaff = rated.items
      .find((x) => x.businessId === business.id)
      ?.professionals.find((x) => x.id === staff.id);
    expect(publicStaff?.portfolioLinks).toEqual(portfolioLinks);
    expect(publicStaff).not.toHaveProperty("portfolioApprovedBy");
    const catalogPath = "/mvp/v1/catalog/" + business.id;
    await expect(anonymous.request(catalogPath)).rejects.toMatchObject({
      status: 401,
    });
    const direct = await customer.request<{
      staff: { id: string; portfolioLinks: string[] }[];
    }>(catalogPath);
    const directExpert = direct.staff.find((x) => x.id === staff.id);
    expect(directExpert?.portfolioLinks).toEqual(portfolioLinks);
    expect(directExpert).not.toHaveProperty("portfolioApprovedBy");
    expect(directExpert).not.toHaveProperty("portfolioApprovedAt");
    await manager.request(staffPath, "PATCH", { portfolioLinks: [] });
    const withdrawn = await anonymous.request<DiscoverySearchResponse>(
      "/discovery/professionals?professionalId=" + staff.id,
    );
    expect(
      withdrawn.items
        .find((x) => x.businessId === business.id)
        ?.professionals.find((x) => x.id === staff.id)?.portfolioLinks,
    ).toBeUndefined();
    const directAfterWithdrawal = await customer.request<{
      staff: { id: string; portfolioLinks: string[] }[];
    }>(catalogPath);
    expect(
      directAfterWithdrawal.staff.find((x) => x.id === staff.id)
        ?.portfolioLinks,
    ).toEqual([]);
    // The web pilot is scoped per published service. A basket may not widen it.
    const addon = await db.service.create({
      data: {
        businessId: business.id,
        categoryId: service.categoryId,
        name: "CI Finish",
        slug: "ci-finish",
        price: "50",
        durationMinutes: 30,
        currency: "TRY",
      },
    });
    await db.staffProfileService.create({
      data: {
        businessId: business.id,
        staffId: staff.id,
        serviceId: addon.id,
        customPrice: "25.50",
        customDurationMinutes: 15,
      },
    });
    const combinedUrl = availability + "&extra=" + addon.id;
    await expect(customer.request(combinedUrl)).rejects.toMatchObject({
      status: 404,
    });
    vi.stubEnv("ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED", "true");
    vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
    await expect(
      customer.request(availability + "&extra=" + otherService.id),
    ).rejects.toMatchObject({ status: 404 });
    const product = await db.catalogProduct.create({
      data: {
        businessId: business.id,
        sku: "PILOT",
        name: "Care",
        price: "14.50",
        currency: "TRY",
        unit: "UNIT",
        stockQuantity: "215",
        lowStockThreshold: "180",
        isPublic: true,
      },
    });
    const combined = await customer.request<{
      slots: { startsAt: string; endsAt: string }[];
    }>(combinedUrl);
    const nextSlot = combined.slots.at(-1)!;
    expect(Date.parse(nextSlot.endsAt) - Date.parse(nextSlot.startsAt)).toBe(
      45 * 60000,
    );
    const basket = {
      ...bookingInput,
      startsAt: nextSlot.startsAt,
      idempotencyKey: randomUUID(),
      additionalServiceIds: [addon.id],
      requestedProducts: [
        { productId: product.id, price: "14.50", quantity: 2 },
      ],
      expectedPrice: "125.50",
      expectedDurationMinutes: 45,
    };
    await expect(
      customer.request(bookingEndpoint, "POST", {
        ...basket,
        expectedPrice: "100",
      }),
    ).rejects.toMatchObject({ status: 409 });
    const booked = await customer.request<{ id: string }>(
      bookingEndpoint,
      "POST",
      basket,
    );
    expect(await customer.request(bookingEndpoint, "POST", basket)).toEqual(
      booked,
    );
    await expect(
      customer.request(bookingEndpoint, "POST", {
        ...basket,
        requestedProducts: [],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const stored = await db.appointment.findUniqueOrThrow({
      where: { id: booked.id },
    });
    expect(stored.additionalServiceIds).toEqual([addon.id]);
    expect(stored.price.toFixed(2)).toBe("125.50");
    expect(stored.requestedProducts).toEqual([
      { ...basket.requestedProducts[0], name: product.name, currency: "TRY" },
    ]);
    expect(
      await db.appointment.count({
        where: {
          businessId: business.id,
          startsAt: new Date(nextSlot.startsAt),
          staffId: staff.id,
        },
      }),
    ).toBe(1);
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: product.id } })
      ).stockQuantity.toString(),
    ).toBe("215");
    expect(
      await db.inventoryMovement.count({ where: { appointmentId: booked.id } }),
    ).toBe(0);
    // A completed visit must use the contracted service prices, even after a menu edit.
    expect(stored.bookedServiceLines).toEqual([
      { serviceId: service.id, name: service.name, price: "100.00" },
      { serviceId: addon.id, name: addon.name, price: "25.50" },
    ]);
    await db.staffProfileService.updateMany({
      where: {
        businessId: business.id,
        staffId: staff.id,
        serviceId: addon.id,
      },
      data: { customPrice: "77" },
    });
    await db.appointment.update({
      where: { id: booked.id },
      data: { status: "COMPLETED", price: "125.49" },
    });
    const ticketPath = `/businesses/${business.id}/financial/appointments/${booked.id}/ticket`;
    const delivery = { products: [{ productId: product.id, quantity: 2 }] };
    await expect(
      manager.request(ticketPath, "POST", delivery),
    ).rejects.toMatchObject({ status: 409 });
    await db.appointment.update({
      where: { id: booked.id },
      data: { price: stored.price },
    });
    const issuedVisit = await manager.request(ticketPath, "POST", delivery);
    expect(issuedVisit).toMatchObject({
      ticket: {
        appointmentId: booked.id,
        lines: [
          {
            position: 1,
            kind: "SERVICE",
            referenceId: service.id,
            unitAmountMinor: "10000",
          },
          {
            position: 2,
            kind: "SERVICE",
            referenceId: addon.id,
            unitAmountMinor: "2550",
          },
          {
            position: 3,
            kind: "PRODUCT",
            referenceId: product.id,
            quantity: 2,
            unitAmountMinor: "1450",
          },
        ],
      },
    });
    expect(await manager.request(ticketPath, "POST", delivery)).toEqual(
      issuedVisit,
    );
    expect(
      (
        await db.catalogProduct.findUniqueOrThrow({ where: { id: product.id } })
      ).stockQuantity.toString(),
    ).toBe("213");
    await db.business.update({
      where: { id: business.id },
      data: { isPublic: false },
    });
    expect(
      (await serviceMatch.readServiceMatches(anonymous, input)).noMatch,
    ).toBe(true);
    await expect(
      serviceMatch.readMatchPublication(anonymous, match, service.id),
    ).rejects.toMatchObject({ status: 404 });
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
