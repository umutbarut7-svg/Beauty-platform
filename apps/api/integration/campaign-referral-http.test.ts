import { createHash, randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import { campaignLinks, MvpApiClient } from "@beauty-platform/types";
import { hash } from "bcryptjs";
import { DateTime } from "luxon";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Campaign acceptance requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("accepts campaign booking consent, withdrawal and referral redemption through the full API", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const owner = await db.user.create({
    data: {
      email: "campaign-owner-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const outsider = await db.user.create({
    data: {
      email: "campaign-other-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const business = await db.business.create({
    data: {
      name: "Synthetic campaign salon",
      slug: "campaign-" + key,
      timezone: "UTC",
      status: "ACTIVE",
      isPublic: true,
    },
  });
  const other = await db.business.create({
    data: { name: "Synthetic other salon", slug: "campaign-other-" + key },
  });
  const businessId = business.id;
  await db.businessMember.createMany({
    data: [
      { businessId, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: other.id, userId: outsider.id, role: "BUSINESS_OWNER" },
    ],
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
    data: { businessId, name: "CI service", slug: "ci-service" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "CI care",
      slug: "ci-care",
      durationMinutes: 30,
      price: "100",
      currency: "TRY",
    },
  });
  const staff = await db.staff.create({
    data: {
      businessId,
      firstName: "CI",
      lastName: "Professional",
      displayName: "CI Professional",
    },
  });
  const location = await db.location.create({
    data: {
      businessId,
      name: "CI salon",
      address: "CI only",
      city: "Test",
      timezone: "UTC",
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
  const campaign = await db.growthCampaign.create({
    data: {
      businessId,
      marketId: "CI",
      name: "Synthetic campaign",
      status: "ACTIVE",
      audienceRules: {},
      channels: ["SOCIAL"],
    },
  });
  const program = await db.referralProgram.create({
    data: { businessId, marketId: "CI", key: "ci-referral", status: "ACTIVE" },
  });
  await db.referralProgramVersion.create({
    data: {
      programId: program.id,
      version: 1,
      name: "Synthetic referral",
      qualificationRules: {},
      rewardRules: {},
      effectiveFrom: new Date(Date.now() - 60000),
    },
  });

  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("AI_MAX_ESTIMATED_COST_MICROS", "0");
  vi.stubEnv("ORZELL_EVERYWHERE_ENABLED", "true");
  vi.stubEnv(
    "ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED",
    businessId + "/" + service.id,
  );
  vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "true");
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
      "campaign-customer-" + key + "@example.test",
      password,
    );
    const otherAccount = await stranger.signIn(
      "register",
      "campaign-stranger-" + key + "@example.test",
      password,
    );

    expect(
      await campaignLinks.readCampaignOptions(manager, businessId),
    ).toEqual([{ id: campaign.id, name: campaign.name, endsAt: null }]);
    await expect(
      campaignLinks.readCampaignOptions(foreign, businessId),
    ).rejects.toMatchObject({ status: 403 });
    const expiresAt = new Date(Date.now() + 86400000).toISOString();
    const origin = "https://links.orzell.app";
    const issued = await campaignLinks.issueCampaignLink(
      manager,
      businessId,
      campaign.id,
      service.id,
      expiresAt,
      origin,
    );
    expect(campaignLinks.parseCampaignLink(issued.url, origin)).toMatchObject({
      target: { businessId, serviceId: service.id },
      token: issued.token,
    });
    const tokenHash = createHash("sha256").update(issued.token).digest("hex");
    expect(
      await db.growthCampaignReference.findUniqueOrThrow({
        where: { tokenHash },
      }),
    ).toMatchObject({
      businessId,
      campaignId: campaign.id,
      serviceId: service.id,
      revokedAt: null,
    });
    expect(
      await campaignLinks.readCampaignSummary(manager, businessId),
    ).toMatchObject({ linked: 0, completed: 0 });
    const target = {
      businessId,
      serviceId: service.id,
      professionalId: staff.id,
      locationId: location.id,
    };
    const date = DateTime.utc().plus({ weeks: 1 }).startOf("week").toISODate();
    if (!date) throw new Error("Missing fixture date");
    const quote = await customer.request<{
      slots: { startsAt: string; endsAt: string }[];
    }>(
      "/discovery/shared-service/availability?" +
        new URLSearchParams({ ...target, date }),
    );
    const slot = quote.slots[0];
    const second = quote.slots.find(
      (item) => slot && Date.parse(item.startsAt) >= Date.parse(slot.endsAt),
    );
    if (!slot || !second) throw new Error("Missing booking slots");
    const bookingPath = "/discovery/shared-service/bookings";
    const booking = {
      ...target,
      idempotencyKey: randomUUID(),
      startsAt: slot.startsAt,
      expectedPrice: "100",
      expectedCurrency: "TRY",
      expectedDurationMinutes: 30,
    };
    await expect(
      customer.request(bookingPath, "POST", {
        ...booking,
        campaignReference: issued.token,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await db.appointment.count({ where: { businessId } })).toBe(0);
    const consented = {
      ...booking,
      ...campaignLinks.campaignBookingFields(issued.token, true),
    };
    const accepted = await customer.request<{ id: string }>(
      bookingPath,
      "POST",
      consented,
    );
    expect(await customer.request(bookingPath, "POST", consented)).toEqual(
      accepted,
    );
    expect(
      await db.growthCampaignBooking.findUniqueOrThrow({
        where: { appointmentId: accepted.id },
      }),
    ).toMatchObject({
      businessId,
      campaignId: campaign.id,
      consentVersion: "CAMPAIGN_MEASUREMENT_V1",
    });
    await expect(
      customer.request(bookingPath, "POST", booking),
    ).rejects.toMatchObject({ status: 409 });
    const plain = await customer.request<{ id: string }>(bookingPath, "POST", {
      ...booking,
      ...campaignLinks.campaignBookingFields(issued.token, false),
      idempotencyKey: randomUUID(),
      startsAt: second.startsAt,
    });
    expect(
      await db.growthCampaignBooking.findUnique({
        where: { appointmentId: plain.id },
      }),
    ).toBeNull();
    expect(
      await campaignLinks.readCampaignSummary(manager, businessId),
    ).toMatchObject({ linked: 1, completed: 0, revenue: { items: [] } });
    await db.appointment.updateMany({
      where: { businessId, id: { in: [accepted.id, plain.id] } },
      data: { status: "COMPLETED" },
    });
    const booked = await db.appointment.findUniqueOrThrow({
      where: { id: accepted.id },
    });
    const previous = new Date(booked.createdAt.getTime() - 86_400_000);
    const history = await db.appointment.create({
      data: {
        businessId,
        customerId: booked.customerId,
        serviceId: service.id,
        status: "COMPLETED",
        startsAt: new Date(previous.getTime() - 1_800_000),
        endsAt: previous,
        completedAt: previous,
        price: "100",
        currency: "TRY",
      },
    });
    const charge = await db.financialLedgerEntry.create({
      data: {
        businessId,
        type: "CHARGE",
        currency: "TRY",
        amountMinor: 10000n,
        sourceType: "APPOINTMENT",
        sourceId: accepted.id,
        idempotencyKey: randomUUID(),
        reason: "CI consented collection",
      },
    });
    await db.financialLedgerEntry.createMany({
      data: [
        {
          ...charge,
          id: randomUUID(),
          sourceId: plain.id,
          idempotencyKey: randomUUID(),
        },
        {
          ...charge,
          id: randomUUID(),
          businessId: other.id,
          idempotencyKey: randomUUID(),
        },
        {
          ...charge,
          id: randomUUID(),
          sourceType: "RETAIL_TICKET",
          idempotencyKey: randomUUID(),
        },
      ],
    });
    for (const amountMinor of [1000n, 1500n]) {
      const refund = await db.financialLedgerEntry.create({
        data: {
          businessId,
          type: "REFUND",
          currency: "TRY",
          amountMinor,
          sourceType: "REFUND",
          sourceId: charge.id,
          idempotencyKey: randomUUID(),
          reason: "CI partial refund",
          reversalOfId: charge.id,
        },
      });
      await db.refundRecord.create({
        data: {
          businessId,
          originalEntryId: charge.id,
          ledgerEntryId: refund.id,
          currency: "TRY",
          amountMinor,
          idempotencyKey: randomUUID(),
          reason: "CI partial refund",
          actorId: owner.id,
        },
      });
    }
    expect(
      await campaignLinks.readCampaignSummary(manager, businessId),
    ).toMatchObject({
      linked: 1,
      completed: 1,
      returning: 1,
      revenue: {
        truncated: false,
        items: [
          {
            campaignId: campaign.id,
            campaignName: campaign.name,
            currency: "TRY",
            collectedMinor: "10000",
            refundedMinor: "2500",
            netMinor: "7500",
          },
        ],
      },
    });
    await expect(
      campaignLinks.withdrawCampaignMeasurement(
        stranger,
        businessId,
        accepted.id,
        otherAccount.id,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      campaignLinks.readCampaignSummary(foreign, businessId),
    ).rejects.toMatchObject({ status: 403 });
    await campaignLinks.revokeCampaignLink(manager, businessId, issued.token);
    expect(
      await db.growthCampaignReference.findUniqueOrThrow({
        where: { tokenHash },
      }),
    ).toMatchObject({ revokedAt: expect.any(Date) });
    await expect(
      customer.request(bookingPath, "POST", {
        ...consented,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "false");
    await campaignLinks.withdrawCampaignMeasurement(
      customer,
      businessId,
      accepted.id,
      account.id,
    );
    await campaignLinks.withdrawCampaignMeasurement(
      customer,
      businessId,
      accepted.id,
      account.id,
    );
    expect(
      await db.growthCampaignBooking.count({ where: { businessId } }),
    ).toBe(0);
    const preservedBookings = await db.appointment.findMany({
      where: { businessId },
      select: { id: true },
    });
    expect(preservedBookings.map(({ id }) => id).sort()).toEqual(
      [accepted.id, plain.id, history.id].sort(),
    );
    vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "true");
    expect(
      await campaignLinks.readCampaignSummary(manager, businessId),
    ).toMatchObject({
      linked: 0,
      completed: 0,
      returning: 0,
      revenue: { items: [] },
    });
    expect(
      await db.financialLedgerEntry.findUnique({
        where: { id: charge.id },
        select: { amountMinor: true },
      }),
    ).toEqual({ amountMinor: 10000n });

    const growth = "/businesses/" + businessId + "/growth";
    const code = await manager.request<{ id: string; code: string }>(
      growth + "/codes",
      "POST",
      {
        programId: program.id,
        ownerType: "USER",
        ownerId: account.id,
        usageLimit: 1,
      },
    );
    expect(
      await anonymous.request("/growth/referrals/resolve/" + code.code),
    ).toMatchObject({ code: code.code, path: "/r/" + code.code });
    const redemption = {
      code: code.code,
      referredType: "USER",
      referredId: otherAccount.id,
      idempotencyKey: randomUUID(),
    };
    await expect(
      foreign.request(growth + "/referrals", "POST", redemption),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      manager.request(growth + "/referrals", "POST", {
        ...redemption,
        referredId: account.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    const referred = await manager.request<{ id: string; state: string }>(
      growth + "/referrals",
      "POST",
      redemption,
    );
    expect(referred.state).toBe("CREATED");
    expect(
      await manager.request(growth + "/referrals", "POST", redemption),
    ).toEqual(referred);
    await expect(
      manager.request(growth + "/referrals", "POST", {
        ...redemption,
        referredId: owner.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      manager.request(growth + "/referrals", "POST", {
        ...redemption,
        idempotencyKey: randomUUID(),
        referredId: owner.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await db.referralCode.findUniqueOrThrow({ where: { id: code.id } }),
    ).toMatchObject({ usageCount: 1 });
    await expect(
      anonymous.request("/growth/referrals/resolve/" + code.code),
    ).rejects.toMatchObject({ status: 404 });
    const transition = growth + "/referrals/" + referred.id + "/transition";
    await expect(
      manager.request(transition, "POST", {
        state: "CONVERTED",
        reason: "CI invalid transition",
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    const event = {
      state: "SIGNED_UP",
      reason: "CI registration",
      idempotencyKey: randomUUID(),
    };
    expect(await manager.request(transition, "POST", event)).toMatchObject({
      state: "SIGNED_UP",
    });
    expect(await manager.request(transition, "POST", event)).toMatchObject({
      state: "SIGNED_UP",
    });
    expect(
      await db.referralTransition.count({
        where: { businessId, referralId: referred.id },
      }),
    ).toBe(1);
    expect(
      await db.growthRiskAssessment.count({
        where: { businessId, referralId: referred.id },
      }),
    ).toBe(1);
    expect(await db.growthReward.count({ where: { businessId } })).toBe(0);
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
