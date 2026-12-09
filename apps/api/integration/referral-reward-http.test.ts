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

    const growth = "/businesses/" + businessId + "/growth";
    const code = await manager.request<{ id: string; code: string }>(
      growth + "/codes",
      "POST",
      { programId: program.id, ownerType: "USER", ownerId: account.id },
    );
    const referred = await manager.request<{ id: string }>(
      growth + "/referrals",
      "POST",
      {
        code: code.code,
        referredType: "USER",
        referredId: otherAccount.id,
        idempotencyKey: randomUUID(),
      },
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
    await expect(
      manager.request(rewards, "POST", request),
    ).rejects.toMatchObject({ status: 409 });
    for (const state of ["SIGNED_UP", "QUALIFIED", "CONVERTED"]) {
      await manager.request(
        growth + "/referrals/" + referred.id + "/transition",
        "POST",
        {
          state,
          reason: "Synthetic acceptance",
          idempotencyKey: randomUUID(),
        },
      );
    }
    await expect(
      foreign.request(rewards, "POST", request),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      customer.request(rewards, "POST", request),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      manager.request(rewards, "POST", { ...request, amountMinor: "invalid" }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      manager.request(rewards, "POST", { ...request, beneficiaryId: owner.id }),
    ).rejects.toMatchObject({ status: 409 });
    const reward = await manager.request<{
      id: string;
      creditGrantId: string;
      ledgerEntryId: string;
    }>(rewards, "POST", request);
    expect(reward).toMatchObject({
      amountMinor: "12500",
      currency: "TRY",
      status: "GRANTED",
    });
    expect(await manager.request(rewards, "POST", request)).toEqual(reward);
    await expect(
      manager.request(rewards, "POST", { ...request, amountMinor: "12501" }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      manager.request(rewards, "POST", {
        ...request,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    const second = await manager.request<{ id: string }>(rewards, "POST", {
      ...request,
      beneficiaryId: otherAccount.id,
      idempotencyKey: randomUUID(),
    });
    expect(
      await db.financialCreditGrant.findUniqueOrThrow({
        where: { id: reward.creditGrantId },
      }),
    ).toMatchObject({
      businessId,
      userId: account.id,
      amountMinor: 12500n,
      currency: "TRY",
    });
    expect(
      await db.financialLedgerEntry.findUniqueOrThrow({
        where: { id: reward.ledgerEntryId },
      }),
    ).toMatchObject({
      businessId,
      type: "CREDIT",
      amountMinor: 12500n,
      currency: "TRY",
    });
    const credits = "/businesses/" + businessId + "/financial/credits";
    await expect(foreign.request(credits)).rejects.toMatchObject({
      status: 403,
    });
    await expect(customer.request(credits)).rejects.toMatchObject({
      status: 403,
    });
    expect(await manager.request(credits)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: reward.creditGrantId,
          amountMinor: "12500",
          eligibleRemainderMinor: "12500",
          creditStatus: "RECORDED",
          spendingEnabled: false,
        }),
      ]),
    );
    const reverse = growth + "/rewards/" + reward.id + "/reverse";
    const event = {
      reason: "Synthetic reversal",
      idempotencyKey: randomUUID(),
    };
    await expect(foreign.request(reverse, "POST", event)).rejects.toMatchObject(
      { status: 403 },
    );
    const reversed = await manager.request(reverse, "POST", event);
    expect(reversed).toMatchObject({
      id: reward.id,
      status: "REVERSED",
      amountMinor: "12500",
    });
    expect(await manager.request(reverse, "POST", event)).toEqual(reversed);
    await expect(
      manager.request(reverse, "POST", { ...event, reason: "Changed reason" }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      manager.request(
        growth + "/rewards/" + second.id + "/reverse",
        "POST",
        event,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      manager.request(reverse, "POST", {
        ...event,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await db.growthReward.findUniqueOrThrow({ where: { id: second.id } }),
    ).toMatchObject({ status: "GRANTED" });
    expect(
      await db.financialLedgerEntry.findMany({
        where: { businessId, reversalOfId: reward.ledgerEntryId },
      }),
    ).toEqual([
      expect.objectContaining({
        type: "REVERSAL",
        amountMinor: -12500n,
        currency: "TRY",
        sourceId: reward.id,
      }),
    ]);
    expect(await db.financialCreditGrant.count({ where: { businessId } })).toBe(
      2,
    );
    expect(await db.financialLedgerEntry.count({ where: { businessId } })).toBe(
      3,
    );
    expect(await db.growthReward.count({ where: { businessId } })).toBe(2);
    expect(await manager.request(credits)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: reward.creditGrantId,
          creditStatus: "REVOKED",
          eligibleRemainderMinor: "0",
          spendingEnabled: false,
        }),
        expect.objectContaining({
          userId: otherAccount.id,
          creditStatus: "RECORDED",
          eligibleRemainderMinor: "12500",
          spendingEnabled: false,
        }),
      ]),
    );
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
