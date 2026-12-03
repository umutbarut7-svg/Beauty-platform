import { MonetizationController } from "./monetization.controller.js";
import { describe, expect, it, vi } from "vitest";
import { GlobalizationEngine } from "../globalization/globalization-engine.service.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { MonetizationService } from "./monetization.service.js";
const user = { id: "u", email: "u@x.com", role: "BUSINESS_OWNER" as const };
function fixture() {
  const charge = {
    id: "charge",
    businessId: "a",
    type: "CHARGE",
    amountMinor: 1000n,
    currency: "GBP",
  };
  const db: Record<string, unknown> = {
    $queryRawUnsafe: vi.fn(),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    tenantGlobalizationProfile: {
      findFirst: vi.fn().mockResolvedValue({ marketId: "m" }),
    },
    monetizationPlan: { findMany: vi.fn().mockResolvedValue([]) },
    monetizationSubscription: {
      findFirst: vi.fn().mockResolvedValue({
        id: "sub",
        businessId: "a",
        status: "ACTIVE",
        version: 1,
        planVersion: {
          entitlements: [{ key: "ai.requests.max", limitValue: 10n }],
        },
      }),
      update: vi.fn().mockResolvedValue({ id: "sub", status: "PAUSED" }),
    },
    subscriptionChange: { create: vi.fn().mockResolvedValue({ id: "change" }) },
    monetizationUsageRecord: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi
        .fn()
        .mockImplementation(({ data }) => ({ id: "usage", ...data })),
    },
    financialLedgerEntry: {
      findFirst: vi.fn().mockResolvedValue(charge),
      create: vi.fn().mockImplementation(({ data }) => ({
        id: data.type === "REFUND" ? "reversal" : "entry",
        ...data,
      })),
      findMany: vi.fn().mockResolvedValue([charge]),
    },
    business: { findUnique: vi.fn().mockResolvedValue({ id: "a" }) },
    paymentWebhookEvent: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi
        .fn()
        .mockImplementation(({ data }) => ({ id: "webhook", ...data })),
    },
    financialSettlement: { findMany: vi.fn().mockResolvedValue([]) },
    financialCreditGrant: { findMany: vi.fn().mockResolvedValue([]) },
    refundRecord: {
      findFirst: vi.fn().mockResolvedValue(null),
      aggregate: vi.fn().mockResolvedValue({ _sum: { amountMinor: 0n } }),
      create: vi
        .fn()
        .mockImplementation(({ data }) => ({ id: "refund", ...data })),
    },
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const globalization = new GlobalizationEngine();
  return {
    db,
    permissions,
    audit,
    service: new MonetizationService(
      db as never,
      permissions as never,
      audit as never,
      new MonetizationEngine(globalization),
      globalization,
    ),
  };
}
describe("MonetizationService", () => {
  it("serializes ledger amounts as exact decimal minor-unit strings for HTTP", async () => {
    const { service, db } = fixture();
    (
      db.financialLedgerEntry as { findMany: ReturnType<typeof vi.fn> }
    ).findMany.mockResolvedValueOnce([
      { type: "CHARGE", amountMinor: 900719925474099300n, currency: "TRY" },
    ]);
    const summary = await service.summary(user, "a");
    expect(summary).toMatchObject({
      status: "AVAILABLE",
      grossRevenueMinor: "900719925474099300",
      currency: "TRY",
    });
    expect(JSON.parse(JSON.stringify(summary)).grossRevenueMinor).toBe(
      "900719925474099300",
    );
  });
  it("returns exact gross, refund and net revenue for each ledger currency", async () => {
    const { service, db } = fixture();
    (
      db.financialLedgerEntry as { findMany: ReturnType<typeof vi.fn> }
    ).findMany.mockResolvedValueOnce([
      { type: "CHARGE", amountMinor: 900719925474099300n, currency: "TRY" },
      { type: "REFUND", amountMinor: 50n, currency: "TRY" },
      { type: "CHARGE", amountMinor: 100n, currency: "EUR" },
      { type: "PLATFORM_FEE", amountMinor: 10n, currency: "EUR" },
    ]);
    expect(await service.summary(user, "a")).toMatchObject({
      status: "MULTI_CURRENCY_REQUIRES_FX",
      totalsByCurrency: [
        {
          currency: "EUR",
          grossRevenueMinor: "100",
          refundsMinor: "0",
          netRevenueMinor: "90",
        },
        {
          currency: "TRY",
          grossRevenueMinor: "900719925474099300",
          refundsMinor: "50",
          netRevenueMinor: "900719925474099250",
        },
      ],
    });
  });
  it("binds reads to server-side tenant authorization", async () => {
    const { service, permissions } = fixture();
    await service.summary(user, "a");
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "financial:read",
    );
  });
  it("rejects cross-tenant refund references", async () => {
    const { service, db } = fixture();
    (
      db.financialLedgerEntry as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce(null);
    await expect(
      service.refund(user, "b", {
        originalEntryId: "charge-a",
        amountMinor: 100n,
        idempotencyKey: "r",
        reason: "requested",
      }),
    ).rejects.toThrow("Charge not found");
  });
  it("makes usage ingestion idempotent", async () => {
    const { service, db } = fixture();
    const input = {
      marketId: "m",
      metric: "ai.request",
      quantity: 1n,
      source: "AI",
      idempotencyKey: "event",
      occurredAt: new Date(),
    };
    const first = await service.ingestUsage(user, "a", input);
    (
      db.monetizationUsageRecord as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce(first);
    const replay = await service.ingestUsage(user, "a", input);
    expect(replay).toEqual(first);
    expect(
      (db.monetizationUsageRecord as { create: ReturnType<typeof vi.fn> })
        .create,
    ).toHaveBeenCalledTimes(1);
  });
  it("prevents double and over refund", async () => {
    const { service, db } = fixture();
    (
      db.refundRecord as { aggregate: ReturnType<typeof vi.fn> }
    ).aggregate.mockResolvedValueOnce({ _sum: { amountMinor: 900n } });
    await expect(
      service.refund(user, "a", {
        originalEntryId: "charge",
        amountMinor: 200n,
        idempotencyKey: "r",
        reason: "partial",
      }),
    ).rejects.toThrow("exceeds");
  });
  it("returns an existing refund on idempotent replay", async () => {
    const { service, db } = fixture();
    (
      db.refundRecord as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce({
      id: "existing",
      originalEntryId: "charge",
      amountMinor: 100n,
      reason: "partial",
    });
    await expect(
      service.refund(user, "a", {
        originalEntryId: "charge",
        amountMinor: 100n,
        idempotencyKey: "r",
        reason: "partial",
      }),
    ).resolves.toMatchObject({ id: "existing" });
  });
  it.each([
    { originalEntryId: "another-charge" },
    { amountMinor: 101n },
    { reason: "another-reason" },
  ])("rejects a refund key reused with changed details: %o", async (change) => {
    const { service, db } = fixture();
    const original = {
      originalEntryId: "charge",
      amountMinor: 100n,
      reason: "partial",
    };
    (
      db.refundRecord as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce({
      id: "existing",
      ...original,
    });
    await expect(
      service.refund(user, "a", {
        ...original,
        idempotencyKey: "r",
        ...change,
      }),
    ).rejects.toThrow("Refund key already used");
    expect(
      (db.financialLedgerEntry as { create: ReturnType<typeof vi.fn> }).create,
    ).not.toHaveBeenCalled();
  });
  it("serializes a saved refund without losing minor-unit precision", async () => {
    const { service, db } = fixture();
    (
      db.refundRecord as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce({
      id: "refund",
      originalEntryId: "charge",
      amountMinor: 900719925474099300n,
      reason: "partial",
    });
    const result = await new MonetizationController(service).refund(user, "a", {
      originalEntryId: "charge",
      amountMinor: "900719925474099300",
      idempotencyKey: "r",
      reason: "partial",
    });
    expect(JSON.parse(JSON.stringify(result)).amountMinor).toBe(
      "900719925474099300",
    );
  });
  it("writes refund reversal and audit records", async () => {
    const { service, audit } = fixture();
    await service.refund(user, "a", {
      originalEntryId: "charge",
      amountMinor: 100n,
      idempotencyKey: "r",
      reason: "partial",
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "financial.refund_created",
        businessId: "a",
      }),
    );
  });
  it("enforces entitlements without plan-name branching", async () => {
    const { service } = fixture();
    await expect(
      service.assertEntitlement("a", "ai.requests.max", 11n),
    ).rejects.toThrow("limit");
    await expect(
      service.assertEntitlement("a", "ai.requests.max", 10n),
    ).resolves.toMatchObject({ key: "ai.requests.max" });
  });
  it("serializes subscription transitions and audits them", async () => {
    const { service, audit } = fixture();
    await service.transitionSubscription(
      user,
      "a",
      "sub",
      "PAUSED",
      "seasonal",
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "financial.subscription_transition" }),
    );
  });
  it("deduplicates verified payment webhooks and resolves tenant server-side", async () => {
    const { service, db } = fixture();
    const provider = {
      verifyAndParseWebhook: vi.fn().mockResolvedValue({
        eventId: "evt",
        type: "payment.succeeded",
        tenantReference: "a",
        resourceReference: "pay",
      }),
    };
    const first = await service.processPaymentWebhook(
      provider as never,
      Buffer.from("signed"),
      "sig",
    );
    (
      db.paymentWebhookEvent as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce(first);
    const second = await service.processPaymentWebhook(
      provider as never,
      Buffer.from("signed"),
      "sig",
    );
    expect(second).toEqual(first);
    expect(
      (db.paymentWebhookEvent as { create: ReturnType<typeof vi.fn> }).create,
    ).toHaveBeenCalledTimes(1);
  });
  it("returns no-data rather than financial zero for an empty ledger", async () => {
    const { service, db } = fixture();
    (
      db.financialLedgerEntry as { findMany: ReturnType<typeof vi.fn> }
    ).findMany.mockResolvedValueOnce([]);
    await expect(service.summary(user, "a")).resolves.toMatchObject({
      status: "INSUFFICIENT_DATA",
    });
  });
});

it("keeps the selected 30-day ledger window inside the authorized business", async () => {
  const { service, db } = fixture();
  const ledger = db.financialLedgerEntry as {
    findMany: ReturnType<typeof vi.fn>;
  };
  await expect(service.summary(user, "a", "last30")).resolves.toMatchObject({
    period: "last30",
  });
  const where = ledger.findMany.mock.calls[0]?.[0].where;
  expect(where.businessId).toBe("a");
  expect(where.createdAt.lt.getTime() - where.createdAt.gte.getTime()).toBe(
    30 * 86_400_000,
  );
  await expect(service.summary(user, "a", "unknown")).rejects.toThrow(
    "Invalid financial summary period",
  );
  expect(ledger.findMany).toHaveBeenCalledTimes(1);
});

it("isolates the half-open 30-day window and reconciles each currency independently", async () => {
  const { service, db, permissions } = fixture();
  const ledger = db.financialLedgerEntry as {
    findMany: ReturnType<typeof vi.fn>;
  };
  const end = new Date("2026-12-03T12:00:00.000Z");
  const start = new Date("2026-11-03T12:00:00.000Z");
  const row = (
    businessId: string,
    createdAt: Date,
    currency: string,
    type: string,
    amountMinor: bigint,
  ) => ({ businessId, createdAt, currency, type, amountMinor });
  const rows = [
    row("a", new Date(start.getTime() - 1), "TRY", "CHARGE", 999n),
    row("a", start, "TRY", "CHARGE", 2000n),
    row("a", start, "TRY", "REFUND", 300n),
    row("a", start, "TRY", "COMMISSION", 200n),
    row("a", start, "TRY", "PLATFORM_FEE", 100n),
    row("a", new Date(end.getTime() - 1), "EUR", "CHARGE", 500n),
    row("a", end, "EUR", "COMMISSION", 450n),
    row("b", start, "TRY", "CHARGE", 9999n),
  ];
  ledger.findMany.mockImplementation(async ({ where }) =>
    rows.filter(
      (entry) =>
        entry.businessId === where.businessId &&
        entry.createdAt >= where.createdAt.gte &&
        entry.createdAt < where.createdAt.lt,
    ),
  );
  vi.useFakeTimers();
  vi.setSystemTime(end);
  try {
    const summary = await service.summary(user, "a", "last30");
    expect(summary).toMatchObject({
      period: "last30",
      totalsByCurrency: [
        {
          currency: "EUR",
          grossRevenueMinor: "500",
          refundsMinor: "0",
          platformRevenueMinor: "0",
          netRevenueMinor: "500",
        },
        {
          currency: "TRY",
          grossRevenueMinor: "2000",
          refundsMinor: "300",
          platformRevenueMinor: "300",
          netRevenueMinor: "1400",
        },
      ],
    });
    expect(ledger.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { businessId: "a", createdAt: { gte: start, lt: end } },
      }),
    );
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "financial:read",
    );
    permissions.assertBusinessAccess.mockRejectedValueOnce(
      new Error("Forbidden"),
    );
    await expect(service.summary(user, "b", "last30")).rejects.toThrow(
      "Forbidden",
    );
    expect(ledger.findMany).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
