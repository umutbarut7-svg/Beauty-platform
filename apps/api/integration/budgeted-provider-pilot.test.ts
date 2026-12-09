import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it, vi } from "vitest";
import type { PrismaService } from "../src/database/prisma.service.js";
import { MetricsService } from "../src/infrastructure/metrics.service.js";
import { AIProviderBudgetService } from "../src/monetization/ai-provider-budget.service.js";
import { OpenAiBeautyProvider } from "../src/mvp/providers/openai-beauty.provider.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Provider acceptance requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("commits actual database admission, one receipt and uncertain-spend protection before live activation", async () => {
  // Never replace a pre-existing budget, even inside the disposable database.
  expect(
    await db.aIProviderBudget.findUnique({ where: { provider: "OPENAI" } }),
  ).toBeNull();
  const key = randomUUID();
  const business = await db.business.create({
    data: { name: "Synthetic AI pilot", slug: "ai-pilot-" + key },
  });
  const owner = await db.user.create({
    data: {
      email: "ai-pilot-" + key + "@example.test",
      passwordHash: "synthetic-not-a-credential",
      role: "BUSINESS_OWNER",
    },
  });
  await db.businessMember.create({
    data: {
      businessId: business.id,
      userId: owner.id,
      role: "BUSINESS_OWNER",
    },
  });
  const market = await db.market.create({ data: { key, countryCode: "TR" } });
  const config = await db.marketConfiguration.create({
    data: {
      marketId: market.id,
      version: 1,
      defaultLocale: "tr-TR",
      supportedLocales: ["tr-TR"],
      defaultCurrency: "TRY",
      supportedCurrencies: ["TRY"],
      defaultTimezone: "Europe/Istanbul",
      supportedTimezones: ["Europe/Istanbul"],
      measurementSystem: "METRIC",
      dateFormatPolicy: {},
      timeFormatPolicy: {},
      numberFormatPolicy: {},
      currencyDisplayPolicy: {},
      phonePolicy: {},
      addressPolicy: {},
      bookingPolicy: {},
      featureFlags: {},
      supportedPaymentMethods: [],
      effectiveFrom: new Date(),
    },
  });
  await db.tenantGlobalizationProfile.create({
    data: {
      businessId: business.id,
      marketId: market.id,
      marketConfigurationId: config.id,
      preferredLocale: "tr-TR",
      preferredCurrency: "TRY",
      preferredTimezone: "Europe/Istanbul",
      measurementSystem: "METRIC",
    },
  });
  const rate = await db.aICostConfiguration.create({
    data: {
      marketId: market.id,
      provider: "OPENAI",
      model: "text-embedding-3-small",
      version: 1,
      currency: "USD",
      inputPerMillionMinor: 2n,
      outputPerMillionMinor: 0n,
      toolExecutionMinor: 0n,
      effectiveFrom: new Date(Date.now() - 60000),
      status: "ACTIVE",
    },
  });
  await db.aIProviderBudget.create({
    data: {
      provider: "OPENAI",
      currency: "USD",
      limitMicroMinor: 32768n,
      enabled: true,
    },
  });
  const budget = new AIProviderBudgetService(db as unknown as PrismaService);
  const vector = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));
  const actor = {
    actorId: owner.id,
    businessId: business.id,
    event: { kind: "catalog" as const, id: key },
  };
  const env = {
    NODE_ENV: "production",
    MVP_AI_ENABLED: "true",
    OPENAI_API_KEY: "synthetic-integration-key",
    OPENAI_EMBEDDING_MODEL: "text-embedding-3-small",
    MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED: "true",
    MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID: business.id,
    MVP_AI_TENANT_EMBEDDING_COST_CONFIGURATION_ID: rate.id,
    MVP_AI_EMBEDDING_MAX_INPUT_TOKENS: "8192",
  };
  let calls = 0;
  let fail = false;
  const transport = vi.fn(async () => {
    calls++;
    const dispatched = await db.aIProviderCall.findMany({
      where: { businessId: business.id, state: "DISPATCHED" },
    });
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]?.estimatedMicroMinor).toBe(16384n);
    if (fail) throw new Error("Synthetic timeout");
    return new Response(
      JSON.stringify({
        model: "text-embedding-3-small",
        data: [{ embedding: vector }],
        usage: { prompt_tokens: 12, total_tokens: 12 },
      }),
    );
  });
  try {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.stubGlobal("fetch", transport);
    const provider = new OpenAiBeautyProvider(
      new MetricsService(),
      undefined,
      budget,
    );
    const results = await Promise.allSettled([
      provider.embedForActor("Synthetic public service", actor),
      provider.embedForActor("Synthetic public service", actor),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(calls).toBe(1);
    const settled = await db.aIProviderCall.findFirstOrThrow({
      where: { businessId: business.id, state: "SETTLED" },
    });
    expect(settled).toMatchObject({
      inputTokens: 12n,
      outputTokens: 0n,
      actualMicroMinor: 24n,
      currency: "USD",
    });
    const receipts = await db.aICostReceipt.findMany({
      where: { businessId: business.id },
    });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      eventId: "provider-" + settled.id,
      costMicroMinor: 24n,
      inputTokens: 12n,
      currency: "USD",
    });
    await expect(
      provider.embedForActor("Synthetic foreign service", {
        ...actor,
        businessId: "foreign",
      }),
    ).rejects.toThrow("AI_COST_ADMISSION_REQUIRED");
    expect(calls).toBe(1);
    fail = true;
    await expect(
      provider.embedForActor("Synthetic timeout", {
        ...actor,
        event: { kind: "catalog", id: randomUUID() },
      }),
    ).rejects.toThrow("AI_PROVIDER_UNAVAILABLE");
    expect(calls).toBe(2);
    expect(
      await db.aIProviderCall.count({
        where: { businessId: business.id, state: "UNKNOWN" },
      }),
    ).toBe(1);
    expect(
      await db.aIProviderBudget.findUniqueOrThrow({
        where: { provider: "OPENAI" },
      }),
    ).toMatchObject({ enabled: false });
    await expect(
      provider.embedForActor("Synthetic blocked retry", {
        ...actor,
        event: { kind: "catalog", id: randomUUID() },
      }),
    ).rejects.toThrow("AI_COST_ADMISSION_REQUIRED");
    expect(calls).toBe(2);
    expect(
      await db.aICostReceipt.count({ where: { businessId: business.id } }),
    ).toBe(1);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
}, 60000);
