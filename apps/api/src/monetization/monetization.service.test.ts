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
    business: {
      findUnique: vi.fn().mockResolvedValue({
        id: "a",
        timezone: "Europe/Istanbul",
        createdAt: new Date("2020-01-01T00:00:00Z"),
      }),
    },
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
  it("projects real ledger history separately by currency and horizon", async () => {
    const { service, db, permissions } = fixture();
    const groupBy = vi.fn().mockResolvedValue([
      { currency: "GBP", type: "CHARGE", _sum: { amountMinor: 3000n } },
      { currency: "GBP", type: "REFUND", _sum: { amountMinor: 300n } },
      { currency: "GBP", type: "COMMISSION", _sum: { amountMinor: 150n } },
      { currency: "EUR", type: "CHARGE", _sum: { amountMinor: 6000n } },
    ]);
    Object.assign(db.financialLedgerEntry as object, { groupBy });
    const result = await service.ledgerForecast(user, "a", 90);
    expect(result).toMatchObject({
      businessId: "a",
      status: "AVAILABLE",
      horizonDays: 90,
      historyDays: 60,
      forecasts: [
        {
          currency: "EUR",
          grossRevenueMinor: "18000",
          netRevenueMinor: "18000",
        },
        {
          currency: "GBP",
          grossRevenueMinor: "9000",
          refundsMinor: "900",
          feesMinor: "450",
          netRevenueMinor: "7650",
        },
      ],
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "financial:read",
    );
    expect(groupBy).toHaveBeenCalledTimes(2);
    for (const [query] of groupBy.mock.calls) {
      expect(query.where.businessId).toBe("a");
      expect(
        query.where.createdAt.lt.getTime() -
          query.where.createdAt.gte.getTime(),
      ).toBe(30 * 86_400_000);
      expect(query.where.createdAt.lt.getUTCHours()).toBe(21);
    }
    expect(groupBy.mock.calls[0]?.[0].where.createdAt.lt).toEqual(
      groupBy.mock.calls[1]?.[0].where.createdAt.gte,
    );
  });
  it("does not project currencies without charge evidence in both windows", async () => {
    const { service, db } = fixture();
    const groupBy = vi
      .fn()
      .mockResolvedValueOnce([
        { currency: "GBP", type: "CHARGE", _sum: { amountMinor: 100n } },
      ])
      .mockResolvedValueOnce([]);
    Object.assign(db.financialLedgerEntry as object, { groupBy });
    expect(await service.ledgerForecast(user, "a", 30)).toMatchObject({
      status: "INSUFFICIENT_DATA",
      forecasts: [
        { currency: "GBP", observedWindows: 1, status: "INSUFFICIENT_DATA" },
      ],
    });
  });
  it("does not project history from before business creation", async () => {
    const { service, db } = fixture();
    const business = db.business as {
      findUnique: ReturnType<typeof vi.fn>;
    };
    business.findUnique.mockResolvedValueOnce({
      timezone: "Europe/Istanbul",
      createdAt: new Date(),
    });
    const groupBy = vi.fn();
    Object.assign(db.financialLedgerEntry as object, { groupBy });
    expect(await service.ledgerForecast(user, "a", 30)).toMatchObject({
      status: "INSUFFICIENT_DATA",
      fullHistoryPossible: false,
      coverage: "NOT_VERIFIED",
      forecasts: [],
    });
    expect(groupBy).not.toHaveBeenCalled();
  });
  it("rejects invalid forecast horizons before reading the ledger", async () => {
    const { service, db } = fixture();
    for (const days of [0, -1, 1.5, 366, NaN, Infinity]) {
      await expect(service.ledgerForecast(user, "a", days)).rejects.toThrow(
        "Forecast horizon must be 1 to 365 days",
      );
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("does not query the ledger when financial access is denied", async () => {
    const { service, db, permissions } = fixture();
    permissions.assertBusinessAccess.mockRejectedValueOnce(new Error("Denied"));
    await expect(service.ledgerForecast(user, "b", 30)).rejects.toThrow(
      "Denied",
    );
    expect(db.$transaction).not.toHaveBeenCalled();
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
    ).findFirst.mockResolvedValueOnce({ id: "existing" });
    await expect(
      service.refund(user, "a", {
        originalEntryId: "charge",
        amountMinor: 100n,
        idempotencyKey: "r",
        reason: "partial",
      }),
    ).resolves.toEqual({ id: "existing" });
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
