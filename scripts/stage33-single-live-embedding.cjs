/* One synthetic real embedding only; isolated DB and reviewed spend ceiling. */
"use strict";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { writeFileSync } = require("node:fs");
require("reflect-metadata");
const { PrismaClient } = require("@prisma/client");
const {
  AIProviderBudgetService,
} = require("./dist/monetization/ai-provider-budget.service.js");
const {
  OpenAiBeautyProvider,
} = require("./dist/mvp/providers/openai-beauty.provider.js");
const { MetricsService } = require("./dist/infrastructure/metrics.service.js");

const database =
  "postgresql://postgres:postgres@127.0.0.1:5432/beauty_platform_live_ci?schema=public";
const revision = process.env.STAGE33_APPLICATION_SHA ?? "";

async function main() {
  assert.equal(process.env.STAGE33_EMBEDDING_ACCEPTANCE, "confirmed");
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.equal(process.env.DATABASE_URL, database);
  assert.equal(process.env.NODE_ENV, "production");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  assert.ok(process.env.OPENAI_API_KEY?.trim());
  assert.ok(!process.env.AWS_ACCESS_KEY_ID);
  assert.ok(!process.env.AWS_SESSION_TOKEN);
  assert.match(process.env.APPROVED_RATE_CENTS ?? "", /^[1-9][0-9]{0,3}$/);
  const rate = BigInt(process.env.APPROVED_RATE_CENTS);
  const limit = rate * 8192n;
  assert.equal(process.env.APPROVED_MAX_MICROCENTS, limit.toString());
  const evidence = {
    revision,
    run: process.env.GITHUB_RUN_ID,
    scope: "one synthetic embedding; no customer data or vision",
    authorizedRateCentsPerMillion: rate.toString(),
    authorizedMaxMicrocents: limit.toString(),
    status: "FAIL",
    stage: "isolated-database",
  };
  const db = new PrismaClient({ datasourceUrl: database });
  let businessId;
  try {
    assert.equal(await db.aIProviderBudget.count(), 0);
    assert.equal(await db.aIProviderCall.count(), 0);
    const key = randomUUID();
    const business = await db.business.create({
      data: { name: "Synthetic AI acceptance", slug: "synthetic-" + key },
    });
    businessId = business.id;
    const owner = await db.user.create({
      data: {
        email: "synthetic-" + key + "@example.test",
        passwordHash: "not-a-credential",
        role: "BUSINESS_OWNER",
      },
    });
    await db.businessMember.create({
      data: {
        businessId,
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
        businessId,
        marketId: market.id,
        marketConfigurationId: config.id,
        preferredLocale: "tr-TR",
        preferredCurrency: "TRY",
        preferredTimezone: "Europe/Istanbul",
        measurementSystem: "METRIC",
      },
    });
    const pricing = await db.aICostConfiguration.create({
      data: {
        marketId: market.id,
        provider: "OPENAI",
        model: "text-embedding-3-small",
        version: 1,
        currency: "USD",
        inputPerMillionMinor: rate,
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
        limitMicroMinor: limit,
        enabled: true,
      },
    });
    Object.assign(process.env, {
      MVP_AI_ENABLED: "true",
      OPENAI_EMBEDDING_MODEL: "text-embedding-3-small",
      MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED: "true",
      MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID: businessId,
      MVP_AI_TENANT_EMBEDDING_COST_CONFIGURATION_ID: pricing.id,
      MVP_AI_EMBEDDING_MAX_INPUT_TOKENS: "8192",
    });
    const budget = new AIProviderBudgetService(db);
    const provider = new OpenAiBeautyProvider(
      new MetricsService(),
      undefined,
      budget,
    );
    assert.equal(provider.canRequest("responses"), false);
    evidence.stage = "single-provider-call";
    const result = await provider.embedForActor("Synthetic salon service", {
      actorId: owner.id,
      businessId,
      event: { kind: "catalog", id: key },
    });
    assert.equal(result.vector.length, 1536);
    evidence.stage = "durable-settlement";
    const calls = await db.aIProviderCall.findMany({ where: { businessId } });
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.equal(call.state, "SETTLED");
    assert.equal(call.estimatedMicroMinor, limit);
    assert.ok(call.inputTokens > 0n && call.inputTokens <= 8192n);
    assert.equal(call.outputTokens, 0n);
    assert.equal(call.actualMicroMinor, call.inputTokens * rate);
    const receipts = await db.aICostReceipt.findMany({
      where: { businessId },
    });
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].eventId, "provider-" + call.id);
    assert.equal(receipts[0].costMicroMinor, call.actualMicroMinor);
    assert.equal(receipts[0].currency, "USD");
    evidence.stage = "complete";
    evidence.status = "PASS";
  } catch {
    process.exitCode = 1;
  } finally {
    try {
      const calls = businessId
        ? await db.aIProviderCall.findMany({ where: { businessId } })
        : [];
      evidence.calls = calls.map((call) => ({
        state: call.state,
        inputTokens: call.inputTokens?.toString() ?? null,
        actualMicrocents: call.actualMicroMinor?.toString() ?? null,
        heldMicrocents: call.estimatedMicroMinor.toString(),
      }));
    } catch {
      evidence.status = "FAIL";
      evidence.ledgerReadFailed = true;
      process.exitCode = 1;
    }
    await db.$disconnect();
    writeFileSync(
      process.env.RUNNER_TEMP + "/orzell-embedding-evidence.json",
      JSON.stringify(evidence, null, 2) + "\n",
    );
    console.log(evidence.status + ": " + evidence.stage);
  }
}
main().catch(() => {
  console.error("FAIL: synthetic embedding acceptance configuration");
  process.exitCode = 1;
});
