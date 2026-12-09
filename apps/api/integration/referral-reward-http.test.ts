import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import { MvpApiClient } from "@beauty-platform/types";
import { hash } from "bcryptjs";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Reward acceptance requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("accepts referral reward ledger integrity and replay safety through the full API", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const owner = await db.user.create({
    data: {
      email: "reward-owner-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const outsider = await db.user.create({
    data: {
      email: "reward-other-" + key + "@example.test",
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
    data: { name: "Synthetic other salon", slug: "reward-other-" + key },
  });
  const businessId = business.id;
  await db.businessMember.createMany({
    data: [
      { businessId, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: other.id, userId: outsider.id, role: "BUSINESS_OWNER" },
    ],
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
  vi.stubEnv(
    "ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED",
    businessId + "/" + service.id,
  );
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
    await manager.signIn("login", owner.email, password);
    await foreign.signIn("login", outsider.email, password);
    const account = await customer.signIn(
      "register",
      "reward-customer-" + key + "@example.test",
      password,
    );
    const otherAccount = await stranger.signIn(
      "register",
      "reward-stranger-" + key + "@example.test",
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
    ).toMatchObject({ linked: 1, completed: 0 });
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
    expect(await db.appointment.count({ where: { businessId } })).toBe(2);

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
    const growth = "/businesses/" + businessId + "/growth";
    const code = await manager.request<{ id: string; code: string }>(
      growth + "/codes", "POST",
      { programId: program.id, ownerType: "USER", ownerId: account.id },
    );
    const referred = await manager.request<{ id: string }>(
      growth + "/referrals", "POST",
      { code: code.code, referredType: "USER", referredId: otherAccount.id, idempotencyKey: randomUUID() },
    );
    const rewards = growth + "/referrals/" + referred.id + "/rewards";
    const request = {
      beneficiaryType: "USER",
      beneficiaryId: account.id,
      ruleKey: "ci-credit",
      amountMinor: "12500",
      currency: "TRY",
      idempotencyKey: randomUUID(),
    };
    await expect(manager.request(rewards, "POST", request)).rejects.toMatchObject({ status: 409 });
    for (const state of ["SIGNED_UP", "QUALIFIED", "CONVERTED"]) {
      await manager.request(growth + "/referrals/" + referred.id + "/transition", "POST", {
        state, reason: "Synthetic acceptance", idempotencyKey: randomUUID(),
      });
    }
    await expect(foreign.request(rewards, "POST", request)).rejects.toMatchObject({ status: 403 });
    await expect(customer.request(rewards, "POST", request)).rejects.toMatchObject({ status: 403 });
    await expect(manager.request(rewards, "POST", { ...request, amountMinor: "invalid" })).rejects.toMatchObject({ status: 400 });
    await expect(manager.request(rewards, "POST", { ...request, beneficiaryId: owner.id })).rejects.toMatchObject({ status: 409 });
    const reward = await manager.request<{ id: string; creditGrantId: string; ledgerEntryId: string }>(rewards, "POST", request);
    expect(reward).toMatchObject({ amountMinor: "12500", currency: "TRY", status: "GRANTED" });
    expect(await manager.request(rewards, "POST", request)).toEqual(reward);
    await expect(manager.request(rewards, "POST", { ...request, amountMinor: "12501" })).rejects.toMatchObject({ status: 409 });
    await expect(manager.request(rewards, "POST", { ...request, idempotencyKey: randomUUID() })).rejects.toMatchObject({ status: 409 });
    const second = await manager.request<{ id: string }>(rewards, "POST", {
      ...request, beneficiaryId: otherAccount.id, idempotencyKey: randomUUID(),
    });
    expect(await db.financialCreditGrant.findUniqueOrThrow({ where: { id: reward.creditGrantId } })).toMatchObject({
      businessId, userId: account.id, amountMinor: 12500n, currency: "TRY",
    });
    expect(await db.financialLedgerEntry.findUniqueOrThrow({ where: { id: reward.ledgerEntryId } })).toMatchObject({
      businessId, type: "CREDIT", amountMinor: 12500n, currency: "TRY",
    });
    const reverse = growth + "/rewards/" + reward.id + "/reverse";
    const event = { reason: "Synthetic reversal", idempotencyKey: randomUUID() };
    await expect(foreign.request(reverse, "POST", event)).rejects.toMatchObject({ status: 403 });
    const reversed = await manager.request(reverse, "POST", event);
    expect(reversed).toMatchObject({ id: reward.id, status: "REVERSED", amountMinor: "12500" });
    expect(await manager.request(reverse, "POST", event)).toEqual(reversed);
    await expect(manager.request(reverse, "POST", { ...event, reason: "Changed reason" })).rejects.toMatchObject({ status: 409 });
    await expect(manager.request(growth + "/rewards/" + second.id + "/reverse", "POST", event)).rejects.toMatchObject({ status: 409 });
    await expect(manager.request(reverse, "POST", { ...event, idempotencyKey: randomUUID() })).rejects.toMatchObject({ status: 409 });
    expect(await db.growthReward.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: "GRANTED" });
    expect(await db.financialLedgerEntry.findMany({ where: { businessId, reversalOfId: reward.ledgerEntryId } })).toEqual([
      expect.objectContaining({ type: "REVERSAL", amountMinor: -12500n, currency: "TRY", sourceId: reward.id }),
    ]);
    expect(await db.financialCreditGrant.count({ where: { businessId } })).toBe(2);
    expect(await db.financialLedgerEntry.count({ where: { businessId } })).toBe(3);
    expect(await db.growthReward.count({ where: { businessId } })).toBe(2);
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
