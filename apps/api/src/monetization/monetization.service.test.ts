import { MonetizationController } from "./monetization.controller.js";
import { Prisma } from "@prisma/client";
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
    appointmentTicket: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue(null),
    },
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
    get effectiveLedgerEntry() {
      return db.financialLedgerEntry;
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
  it("projects real ledger history separately by currency and horizon", async () => {
    const { service, db, permissions } = fixture();
    const groupBy = vi.fn().mockResolvedValue([
      { currency: "GBP", type: "CHARGE", _sum: { amountMinor: 3000n } },
      { currency: "GBP", type: "REFUND", _sum: { amountMinor: 300n } },
      { currency: "GBP", type: "COMMISSION", _sum: { amountMinor: 150n } },
      { currency: "EUR", type: "CHARGE", _sum: { amountMinor: 6000n } },
    ]);
    Object.assign(db.financialLedgerEntry as object, { groupBy });
    db.$queryRawUnsafe = vi
      .fn()
      .mockResolvedValue([
        { currency: "GBP", olderMinor: "100", recentMinor: "50" },
      ]);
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
          operatingExpenseProjection: {
            expenseMinor: "225",
            netAfterExpenseMinor: "7425",
          },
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
    db.$queryRawUnsafe = vi.fn().mockResolvedValue([]);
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
  it("reports refund reconciliation discrepancies without mutating records", async () => {
    const { service, db, permissions } = fixture();
    const query = vi.fn().mockResolvedValue([
      {
        receiptCount: "4",
        mismatchedReceipts: "1",
        unlinkedRefundEntries: "2",
        overRefundedCharges: "1",
      },
    ]);
    db.$queryRawUnsafe = query;
    const result = await service.refundReconciliation(user, "a", 30);
    expect(result).toMatchObject({
      businessId: "a",
      status: "REVIEW_REQUIRED",
      mismatchedReceipts: "1",
      unlinkedRefundEntries: "2",
      overRefundedCharges: "1",
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "financial:read",
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('r."businessId" = $1'),
      "a",
      expect.any(Date),
      expect.any(Date),
    );
  });
  it.each([
    ["0", "INSUFFICIENT_DATA"],
    ["1", "NO_DISCREPANCIES"],
  ])(
    "distinguishes absent receipts from clean receipts",
    async (count, status) => {
      const { service, db } = fixture();
      db.$queryRawUnsafe = vi.fn().mockResolvedValue([
        {
          receiptCount: count,
          mismatchedReceipts: "0",
          unlinkedRefundEntries: "0",
          overRefundedCharges: "0",
        },
      ]);
      expect(await service.refundReconciliation(user, "a", 1)).toMatchObject({
        status,
      });
    },
  );
  it("rejects invalid ranges and denied access before reconciliation", async () => {
    const { service, db, permissions } = fixture();
    await expect(service.refundReconciliation(user, "a", 91)).rejects.toThrow(
      "Reconciliation range must be 1 to 90 days",
    );
    permissions.assertBusinessAccess.mockRejectedValueOnce(new Error("Denied"));
    await expect(service.refundReconciliation(user, "b", 1)).rejects.toThrow(
      "Denied",
    );
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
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
  it("rejects usage replay with a different quantity", async () => {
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
    const usage = db.monetizationUsageRecord as {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    usage.findFirst.mockResolvedValueOnce(first);
    await expect(
      service.ingestUsage(user, "a", { ...input, quantity: 2n }),
    ).rejects.toThrow("Usage idempotency payload mismatch");
    expect(usage.create).toHaveBeenCalledTimes(1);
  });
  it.each([{ marketId: "other-market" }, { occurredAt: new Date(NaN) }])(
    "rejects invalid usage context (%#)",
    async (change) => {
      const { service, db } = fixture();
      await expect(
        service.ingestUsage(user, "a", {
          marketId: "m",
          metric: "ai.request",
          quantity: 1n,
          source: "AI",
          idempotencyKey: "event",
          occurredAt: new Date(),
          ...change,
        }),
      ).rejects.toThrow();
      expect(
        (db.monetizationUsageRecord as { create: ReturnType<typeof vi.fn> })
          .create,
      ).not.toHaveBeenCalled();
    },
  );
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
      actorId: user.id,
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
  it("rejects a refund replay with a changed amount", async () => {
    const { service, db } = fixture();
    const input = {
      originalEntryId: "charge",
      amountMinor: 100n,
      idempotencyKey: "r",
      reason: "partial",
    };
    const first = await service.refund(user, "a", input);
    (
      db.refundRecord as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce(first);
    await expect(
      service.refund(user, "a", { ...input, amountMinor: 200n }),
    ).rejects.toThrow("Refund idempotency payload mismatch");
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
      actorId: user.id,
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
    const { service, audit, db } = fixture();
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
      db,
    );
  });
  it.each([
    { type: "REFUND" },
    { type: "REVERSAL" },
    { reversalOfId: "charge" },
  ])("rejects new generic refund or reversal entries (%#)", async (change) => {
    const { service, db, audit } = fixture();
    const ledger = db.financialLedgerEntry as {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    ledger.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.createLedgerEntry(user, "a", {
        type: "ADJUSTMENT",
        amountMinor: 100n,
        currency: "GBP",
        sourceType: "TEST",
        sourceId: "sale",
        idempotencyKey: "generic",
        reason: "test",
        ...change,
      }),
    ).rejects.toThrow("Refunds and reversals require a dedicated workflow");
    expect(ledger.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it("passes the ledger transaction to the audit writer", async () => {
    const { service, db, audit } = fixture();
    (
      db.financialLedgerEntry as { findFirst: ReturnType<typeof vi.fn> }
    ).findFirst.mockResolvedValueOnce(null);
    await service.createLedgerEntry(user, "a", {
      type: "CHARGE",
      amountMinor: 100n,
      currency: "GBP",
      sourceType: "TEST",
      sourceId: "sale",
      idempotencyKey: "ledger-test",
      reason: "test",
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "financial.ledger_entry_created",
        resourceId: "entry",
      }),
      db,
    );
  });
  it("propagates a refund audit failure to the transaction", async () => {
    const { service, audit } = fixture();
    audit.record.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(
      service.refund(user, "a", {
        originalEntryId: "charge",
        amountMinor: 100n,
        idempotencyKey: "r",
        reason: "partial",
      }),
    ).rejects.toThrow("audit unavailable");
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
    const { service, audit, db } = fixture();
    await service.transitionSubscription(
      user,
      "a",
      "sub",
      "PAUSED",
      "seasonal",
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "financial.subscription_transition" }),
      db,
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
    expect(first.payloadHash).toMatch(/^[a-f0-9]{64}$/);
    const events = db.paymentWebhookEvent as {
      findFirst: ReturnType<typeof vi.fn>;
    };
    events.findFirst.mockResolvedValueOnce(first);
    await expect(
      service.processPaymentWebhook(
        provider as never,
        Buffer.from("changed amount"),
        "sig",
      ),
    ).rejects.toThrow("Payment webhook replay payload mismatch");
    events.findFirst.mockResolvedValueOnce({
      ...first,
      payloadHash: "verified-by-provider",
    });
    await expect(
      service.processPaymentWebhook(
        provider as never,
        Buffer.from("signed"),
        "sig",
      ),
    ).resolves.toMatchObject({ eventId: "evt" });
    expect(
      (db.paymentWebhookEvent as { create: ReturnType<typeof vi.fn> }).create,
    ).toHaveBeenCalledTimes(1);
  });
  it.each([
    { tenantReference: "b" },
    { type: "payment.failed" },
    { resourceReference: "different-payment" },
  ])("rejects conflicting verified webhook replay %j", async (change) => {
    const { service, db } = fixture();
    const event = {
      eventId: "evt",
      type: "payment.succeeded",
      tenantReference: "a",
      resourceReference: "pay",
    };
    const provider = {
      verifyAndParseWebhook: vi.fn().mockResolvedValue(event),
    };
    const first = await service.processPaymentWebhook(
      provider as never,
      Buffer.from("signed"),
      "sig",
    );
    const events = db.paymentWebhookEvent as {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    events.findFirst.mockResolvedValueOnce(first);
    provider.verifyAndParseWebhook.mockResolvedValueOnce({
      ...event,
      ...change,
    });
    await expect(
      service.processPaymentWebhook(
        provider as never,
        Buffer.from("signed"),
        "sig",
      ),
    ).rejects.toThrow("Payment webhook replay payload mismatch");
    expect(events.create).toHaveBeenCalledTimes(1);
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

it("opens one currency-bound cash shift and closes only the authorized active record", async () => {
  const { service, db, permissions, audit } = fixture();
  const open = {
    id: "shift-1",
    businessId: "a",
    currency: "TRY",
    openingMinor: 1250n,
    countedClosingMinor: null,
    openedAt: new Date(),
    closedAt: null,
  };
  db.business = { findUnique: vi.fn().mockResolvedValue({ currency: "TRY" }) };
  const create = vi.fn().mockResolvedValue(open);
  const raw = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
  raw
    .mockResolvedValueOnce([{ id: "shift-1" }])
    .mockResolvedValueOnce([{ id: "shift-1" }])
    .mockResolvedValueOnce([]);
  db.cashDrawerMovement = {
    groupBy: vi.fn().mockResolvedValue([
      { direction: "IN", _sum: { amountMinor: 500n } },
      { direction: "OUT", _sum: { amountMinor: 100n } },
    ]),
  };
  const groupBy = vi.fn().mockResolvedValue([
    { type: "CHARGE", _sum: { amountMinor: 1500n } },
    { type: "REFUND", _sum: { amountMinor: 200n } },
  ]);
  Object.assign(db.financialLedgerEntry as object, { groupBy });
  const update = vi.fn().mockImplementation(({ data }) => ({
    ...open,
    countedClosingMinor: 2350n,
    closedAt: new Date(),
    ...data,
  }));
  db.cashShift = {
    create,
    findUniqueOrThrow: vi.fn().mockResolvedValue(open),
    update,
  };
  await expect(service.openCashShift(user, "a", "1250", "EUR")).rejects.toThrow(
    "Business currency changed",
  );
  await expect(
    service.openCashShift(user, "a", "1250", "TRY"),
  ).resolves.toMatchObject({ openingMinor: "1250" });
  expect(create).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledWith({
    data: {
      businessId: "a",
      openBusinessId: "a",
      openingMinor: 1250n,
      currency: "TRY",
      openedById: user.id,
    },
  });
  await expect(
    service.closeCashShift(user, "a", "shift-1", "2350"),
  ).rejects.toThrow("A reason is required");
  expect(update).not.toHaveBeenCalled();
  await expect(
    service.closeCashShift(user, "a", "shift-1", "2350", "Sayım fişi"),
  ).resolves.toMatchObject({
    countedClosingMinor: "2350",
    expectedClosingMinor: "2950",
    closingVarianceMinor: "-600",
    closingVarianceReason: "Sayım fişi",
  });
  expect(groupBy).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        businessId: "a",
        cashShiftId: "shift-1",
        currency: "TRY",
        tenderMethod: "CASH",
        type: { in: ["CHARGE", "REFUND"] },
      },
    }),
  );
  expect(update).toHaveBeenCalledWith({
    where: { id: "shift-1", businessId: "a" },
    data: expect.objectContaining({
      openBusinessId: null,
      countedClosingMinor: 2350n,
      closedById: user.id,
      expectedClosingMinor: 2950n,
      closingVarianceMinor: -600n,
      closingVarianceReason: "Sayım fişi",
    }),
  });
  await expect(
    service.closeCashShift(user, "a", "shift-1", "2350"),
  ).rejects.toThrow("Cash shift is not open");
  permissions.assertBusinessAccess.mockRejectedValueOnce(
    new Error("Forbidden"),
  );
  await expect(
    service.closeCashShift(user, "b", "shift-1", "2350"),
  ).rejects.toThrow("Forbidden");
  expect(update).toHaveBeenCalledOnce();
  expect(audit.record).toHaveBeenCalledTimes(2);
  expect(audit.record).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      action: "financial.cash_shift_opened",
      businessId: "a",
      actorId: user.id,
      resourceId: "shift-1",
      metadata: { currency: "TRY", openingMinor: "1250" },
    }),
    db,
  );
  expect(audit.record).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      action: "financial.cash_shift_closed",
      businessId: "a",
      actorId: user.id,
      resourceId: "shift-1",
      metadata: {
        currency: "TRY",
        expectedClosingMinor: "2950",
        countedClosingMinor: "2350",
        closingVarianceMinor: "-600",
      },
    }),
    db,
  );
});

it("links a single exact collection to the completed appointment and reuses identical retries", async () => {
  const { service, db } = fixture();
  const charge = {
    id: "entry",
    businessId: "a",
    sourceId: "booking",
    idempotencyKey: "appointment-collection:booking",
    tenderMethod: "POS",
    currency: "TRY",
    amountMinor: 125050n,
  };
  const findMany = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValue([charge]);
  const create = vi.fn().mockResolvedValue(charge);
  db.financialLedgerEntry = { findMany, create };
  const findFirst = vi
    .fn()
    .mockResolvedValue({ price: "1250.50", currency: "TRY" });
  db.appointment = { findFirst };
  db.currencyDefinition = {
    findUnique: vi.fn().mockResolvedValue(null),
  };
  await expect(
    service.collectAppointment(user, "a", "booking", "POS"),
  ).resolves.toMatchObject({
    appointmentId: "booking",
    method: "POS",
    amountMinor: "125050",
  });
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: "booking", businessId: "a", status: "COMPLETED" },
    }),
  );
  expect(create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      businessId: "a",
      type: "CHARGE",
      sourceType: "APPOINTMENT",
      sourceId: "booking",
      actorId: user.id,
      tenderMethod: "POS",
      amountMinor: 125050n,
    }),
  });
  await expect(
    service.collectAppointment(user, "a", "booking", "POS"),
  ).resolves.toMatchObject({ id: "entry" });
  await expect(
    service.collectAppointment(user, "a", "booking", "BANK_TRANSFER"),
  ).rejects.toThrow("already has a recorded charge");
  expect(create).toHaveBeenCalledOnce();
});

it("requires a same-currency open cash shift for cash collection", async () => {
  const { service, db } = fixture();
  const create = vi.fn();
  db.financialLedgerEntry = { findMany: vi.fn().mockResolvedValue([]), create };
  db.appointment = {
    findFirst: vi.fn().mockResolvedValue({ price: "10.00", currency: "TRY" }),
  };
  db.currencyDefinition = {
    findUnique: vi.fn().mockResolvedValue({ minorUnit: 2 }),
  };
  const raw = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
  raw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
  await expect(
    service.collectAppointment(user, "a", "booking", "CASH"),
  ).rejects.toThrow("Open a cash shift");
  expect(raw).toHaveBeenLastCalledWith(
    expect.stringContaining("FOR UPDATE"),
    "a",
    "TRY",
  );
  expect(create).not.toHaveBeenCalled();
});

it("splits a booking across tender methods, rejects excess and safely replays the same installment", async () => {
  const { service, db } = fixture();
  const rows: Array<{
    id: string;
    businessId: string;
    sourceId: string;
    idempotencyKey: string;
    tenderMethod: string;
    currency: string;
    amountMinor: bigint;
  }> = [];
  const raw = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
  db.appointment = {
    findFirst: vi.fn().mockResolvedValue({ price: "100.00", currency: "TRY" }),
  };
  db.currencyDefinition = { findUnique: vi.fn().mockResolvedValue(null) };
  const create = vi.fn(async ({ data }) => {
    const row = { ...data, id: `ledger-${rows.length + 1}` };
    rows.push(row);
    return row;
  });
  const groupBy = vi.fn(async () => [
    {
      currency: "TRY",
      _sum: {
        amountMinor: rows.reduce((sum, entry) => sum + entry.amountMinor, 0n),
      },
    },
  ]);
  db.financialLedgerEntry = {
    create,
    groupBy,
    findFirst: vi.fn(
      async ({ where }) =>
        rows.find(
          (row) =>
            row.businessId === where.businessId &&
            row.sourceId === where.sourceId &&
            row.idempotencyKey === where.idempotencyKey,
        ) ?? null,
    ),
  };
  await expect(
    service.collectAppointment(
      user,
      "a",
      "booking",
      "POS",
      "4000",
      "pos-first",
    ),
  ).resolves.toMatchObject({ id: "ledger-1", amountMinor: "4000" });
  await expect(
    service.collectAppointment(
      user,
      "a",
      "booking",
      "BANK_TRANSFER",
      "6000",
      "transfer-second",
    ),
  ).resolves.toMatchObject({ id: "ledger-2", amountMinor: "6000" });
  await expect(
    service.collectAppointment(
      user,
      "a",
      "booking",
      "POS",
      "4000",
      "pos-first",
    ),
  ).resolves.toMatchObject({ id: "ledger-1" });
  await expect(
    service.collectAppointment(
      user,
      "a",
      "booking",
      "POS",
      "3999",
      "pos-first",
    ),
  ).rejects.toThrow("request ID already used");
  await expect(
    service.collectAppointment(user, "a", "booking", "POS", "1", "extra"),
  ).rejects.toThrow("exceeds remaining");
  expect(create).toHaveBeenCalledTimes(2);
  expect(
    raw.mock.calls.every(
      ([, key]) =>
        key === JSON.stringify(["appointment-collection", "a", "booking"]),
    ),
  ).toBe(true);
  expect(groupBy).toHaveBeenCalledWith(
    expect.objectContaining({
      by: ["currency"],
      where: {
        businessId: "a",
        type: "CHARGE",
        sourceType: { in: ["APPOINTMENT", "BOOKING"] },
        sourceId: "booking",
      },
    }),
  );
});

it("creates one tenant-scoped service ticket from the completed appointment snapshot", async () => {
  const { service, db, permissions } = fixture();
  db.appointment = {
    findFirst: vi.fn().mockResolvedValue({
      price: "1250.50",
      currency: "TRY",
      serviceId: "service-1",
      service: { name: "Saç bakımı" },
    }),
  };
  db.currencyDefinition = { findUnique: vi.fn().mockResolvedValue(null) };
  const stored = {
    id: "ticket-1",
    businessId: "a",
    appointmentId: "booking",
    currency: "TRY",
    createdAt: new Date(),
    lines: [
      {
        position: 1,
        kind: "SERVICE",
        referenceId: "service-1",
        label: "Saç bakımı",
        quantity: 1,
        unitAmountMinor: 125050n,
      },
    ],
  };
  const findUnique = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValue(stored);
  const create = vi.fn().mockResolvedValue(stored);
  db.appointmentTicket = { findUnique, create };
  const first = await service.createAppointmentTicket(user, "a", "booking");
  expect(first).toMatchObject({
    ticket: {
      id: "ticket-1",
      lines: [{ label: "Saç bakımı", unitAmountMinor: "125050" }],
    },
  });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        businessId: "a",
        appointmentId: "booking",
        createdById: user.id,
        lines: { create: stored.lines[0] },
      }),
    }),
  );
  expect(await service.createAppointmentTicket(user, "a", "booking")).toEqual(
    first,
  );
  expect(await service.appointmentTicket(user, "a", "booking")).toEqual(first);
  expect(findUnique).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: {
        businessId_appointmentId: { businessId: "a", appointmentId: "booking" },
      },
    }),
  );
  permissions.assertBusinessAccess.mockRejectedValueOnce(
    new Error("Forbidden"),
  );
  await expect(
    service.createAppointmentTicket(user, "b", "booking"),
  ).rejects.toThrow("Forbidden");
  expect(create).toHaveBeenCalledOnce();
});

it("issues one mixed ticket and reduces tenant stock once, with the mixed balance used for split payment", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    const { service, db, permissions } = fixture();
    db.appointment = {
      findFirst: vi.fn().mockResolvedValue({
        price: "10",
        currency: "TRY",
        serviceId: "service",
        service: { name: "Bakım" },
      }),
    };
    db.currencyDefinition = { findUnique: vi.fn().mockResolvedValue(null) };
    const findProduct = vi.fn().mockResolvedValue({
      id: "retail",
      name: "Şampuan",
      currency: "TRY",
      price: "2.50",
      revision: 4,
      stockQuantity: new Prisma.Decimal(2),
    });
    const decrement = vi.fn().mockResolvedValue({ count: 1 });
    db.catalogProduct = { findFirst: findProduct, updateMany: decrement };
    const stockEvent = vi.fn().mockResolvedValue({ id: "operation" });
    const movement = vi.fn();
    db.inventoryOperation = { create: stockEvent };
    db.inventoryMovement = { create: movement };
    let ticket: unknown = null;
    const findUnique = vi.fn(() => ticket);
    const create = vi.fn(({ data }) => {
      ticket = { ...data, id: "ticket", lines: data.lines.create };
      return ticket;
    });
    db.appointmentTicket = { findUnique, create };
    const products = [
      {
        productId: "retail",
        quantity: 2,
        expectedRevision: 4,
        expectedUnitAmountMinor: "250",
      },
    ];
    await expect(
      service.createAppointmentTicket(user, "a", "booking", [
        { ...products[0]!, expectedRevision: 3 },
      ]),
    ).rejects.toThrow("Product price or stock changed");
    await expect(
      service.createAppointmentTicket(user, "a", "booking", [
        { ...products[0]!, expectedUnitAmountMinor: "251" },
      ]),
    ).rejects.toThrow("Product price or stock changed");
    expect(decrement).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    await expect(
      service.createAppointmentTicket(user, "a", "booking", products),
    ).resolves.toMatchObject({
      ticket: {
        lines: [
          { kind: "SERVICE", unitAmountMinor: "1000" },
          { kind: "PRODUCT", unitAmountMinor: "250", quantity: 2 },
        ],
      },
    });
    expect(findProduct).toHaveBeenCalledWith({
      where: {
        id: "retail",
        businessId: "a",
        isActive: true,
        unit: "UNIT",
      },
    });
    expect(decrement).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "retail", businessId: "a", revision: 4 },
      }),
    );
    expect(stockEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ actorId: user.id, businessId: "a" }),
      }),
    );
    expect(movement).toHaveBeenCalledWith({
      data: expect.objectContaining({
        operationId: "operation",
        businessId: "a",
        productId: "retail",
        direction: "OUT",
        quantityAfter: new Prisma.Decimal(0),
      }),
    });
    await service.createAppointmentTicket(user, "a", "booking", products);
    await expect(
      service.createAppointmentTicket(user, "a", "booking", [
        { productId: "retail", quantity: 1 },
      ]),
    ).rejects.toThrow("different products");
    expect(stockEvent).toHaveBeenCalledOnce();
    expect(movement).toHaveBeenCalledOnce();
    const charge = vi.fn(({ data }) => ({ ...data, id: "charge" }));
    db.financialLedgerEntry = {
      findFirst: vi.fn().mockResolvedValue(null),
      groupBy: vi
        .fn()
        .mockResolvedValue([{ currency: "TRY", _sum: { amountMinor: 1000n } }]),
      create: charge,
    };
    await expect(
      service.collectAppointment(user, "a", "booking", "POS", "501", "excess"),
    ).rejects.toThrow("exceeds remaining");
    await expect(
      service.collectAppointment(user, "a", "booking", "POS", "500", "balance"),
    ).resolves.toMatchObject({ amountMinor: "500" });
    expect(charge).toHaveBeenCalledOnce();
    ticket = null;
    decrement.mockClear();
    await expect(
      service.createAppointmentTicket(user, "a", "booking", [
        { productId: "retail", quantity: 3 },
      ]),
    ).rejects.toThrow("Insufficient stock");
    expect(decrement).not.toHaveBeenCalled();
    permissions.assertBusinessAccess
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Forbidden"));
    await expect(
      service.createAppointmentTicket(user, "b", "booking", products),
    ).rejects.toThrow("Forbidden");
    expect(create).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("links a cash refund to the current same-currency shift and the original charge", async () => {
  const { service, db } = fixture();
  const raw = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
  raw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: "current-shift" }]);
  const ledger = db.financialLedgerEntry as {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  ledger.findFirst.mockResolvedValueOnce({
    id: "charge",
    businessId: "a",
    currency: "TRY",
    amountMinor: 500n,
    tenderMethod: "CASH",
    cashShiftId: "older-shift",
  });
  db.cashShift = {
    findUniqueOrThrow: vi.fn().mockResolvedValue({
      id: "current-shift",
      businessId: "a",
      currency: "TRY",
      openingMinor: 200n,
    }),
  };
  db.cashDrawerMovement = { groupBy: vi.fn().mockResolvedValue([]) };
  Object.assign(ledger, { groupBy: vi.fn().mockResolvedValue([]) });
  await service.refund(user, "a", {
    originalEntryId: "charge",
    amountMinor: 125n,
    idempotencyKey: "cash-return",
    reason: "MANUAL_CASH_REFUND",
  });
  expect(raw).toHaveBeenLastCalledWith(
    expect.stringContaining("FOR UPDATE"),
    "a",
    "TRY",
  );
  expect(ledger.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      businessId: "a",
      type: "REFUND",
      currency: "TRY",
      amountMinor: 125n,
      tenderMethod: "CASH",
      cashShiftId: "current-shift",
      reversalOfId: "charge",
      actorId: user.id,
    }),
  });
});

it("replays a returned ticket line exactly and rejects conflicting reuse without touching stock", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    const { service, db } = fixture();
    let record: unknown = null;
    const createReturn = vi.fn(
      ({ data }) => (record = { id: "return", ...data }),
    );
    db.ticketLineReturn = {
      findUnique: vi.fn(() => record),
      aggregate: vi.fn().mockResolvedValue({ _sum: { quantity: 1 } }),
      create: createReturn,
    };
    db.appointmentTicket = {
      findFirst: vi.fn().mockResolvedValue({
        id: "retail",
        appointmentId: null,
        currency: "TRY",
        lines: [
          {
            kind: "PRODUCT",
            quantity: 2,
            unitAmountMinor: 250n,
            referenceId: "product",
          },
        ],
      }),
    };
    const writeLedger = vi.fn().mockResolvedValue({ id: "refund-ledger" });
    db.financialLedgerEntry = {
      findFirst: vi.fn().mockResolvedValue({
        id: "charge",
        businessId: "a",
        amountMinor: 500n,
        currency: "TRY",
        tenderMethod: "POS",
      }),
      create: writeLedger,
    };
    db.catalogProduct = {
      findFirst: vi.fn().mockResolvedValue({
        id: "product",
        revision: 3,
        stockQuantity: new Prisma.Decimal(1),
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    db.inventoryOperation = {
      create: vi.fn().mockResolvedValue({ id: "operation" }),
    };
    const movement = vi.fn();
    db.inventoryMovement = { create: movement };
    const input = {
      requestId: "first-return",
      reason: "Unused",
      quantity: 1,
      restock: true,
      allocations: [{ originalEntryId: "charge", amountMinor: "250" }],
    };
    const receipt = await service.returnTicketLine(
      user,
      "a",
      "retail",
      1,
      input,
    );
    expect(receipt).toMatchObject({ quantity: 1, restocked: true });
    expect(
      await service.returnTicketLine(user, "a", "retail", 1, input),
    ).toEqual(receipt);
    await expect(
      service.returnTicketLine(user, "a", "retail", 1, {
        ...input,
        restock: false,
      }),
    ).rejects.toThrow("already used");
    expect(createReturn).toHaveBeenCalledOnce();
    expect(movement).toHaveBeenCalledOnce();
    expect(writeLedger).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: "a",
        actorId: user.id,
        type: "REFUND",
        tenderMethod: "POS",
        reversalOfId: "charge",
        amountMinor: 250n,
      }),
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("validates a walk-in sale customer within the same business before changing stock", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  try {
    const { db, permissions, service } = fixture();
    db.appointmentTicket = { findUnique: vi.fn().mockResolvedValue(null) };
    const findCustomer = vi.fn().mockResolvedValue(null);
    db.businessCustomer = { findFirst: findCustomer };
    const findProduct = vi.fn();
    db.catalogProduct = { findFirst: findProduct };
    await expect(
      service.createRetailTicket(user, "a", {
        requestId: "retail-customer",
        currency: "TRY",
        businessCustomerId: "foreign",
        products: [{ productId: "retail", quantity: 1 }],
      }),
    ).rejects.toThrow("Business customer not found");
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "customer:read",
    );
    expect(findCustomer).toHaveBeenCalledWith({
      where: { businessId: "a", id: "foreign", archivedAt: null },
      select: { id: true },
    });
    expect(findProduct).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("cancels unpaid retail without a refund entry and prevents collecting the cancelled balance", async () => {
  const { service, db } = fixture();
  const lines = [{ kind: "PRODUCT", quantity: 2, unitAmountMinor: 250n }];
  const returns: { waivedMinor: bigint }[] = [];
  db.appointmentTicket = {
    findFirst: vi.fn().mockImplementation(async () => ({
      id: "retail",
      appointmentId: null,
      currency: "TRY",
      lines,
      returns,
    })),
  };
  const ticketLineReturn = {
    findUnique: vi.fn().mockResolvedValue(null),
    aggregate: vi.fn().mockResolvedValue({ _sum: { quantity: 0 } }),
    create: vi.fn(({ data }) => {
      returns.push(data);
      return { id: "return", ...data };
    }),
  };
  const ledger = {
    create: vi.fn(),
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    groupBy: vi
      .fn()
      .mockResolvedValue([{ currency: "TRY", _sum: { amountMinor: 100n } }]),
  };
  db.ticketLineReturn = ticketLineReturn;
  db.financialLedgerEntry = ledger;
  const cancellation = {
    requestId: "unpaid-return",
    reason: "Order corrected",
    quantity: 1,
    restock: false,
    allocations: [],
  };
  await expect(
    service.returnTicketLine(user, "a", "retail", 1, cancellation),
  ).resolves.toMatchObject({ waivedMinor: "250" });
  expect(ticketLineReturn.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      businessId: "a",
      actorId: user.id,
      waivedMinor: 250n,
      reason: "Order corrected",
    }),
  });
  await expect(
    service.appointmentCollection(user, "a", "retail", true),
  ).resolves.toMatchObject({ remainingMinor: "150" });
  await expect(
    service.collectAppointment(
      user,
      "a",
      "retail",
      "POS",
      "151",
      "collect",
      true,
    ),
  ).rejects.toThrow("exceeds remaining");
  await expect(
    service.returnTicketLine(user, "a", "retail", 1, {
      ...cancellation,
      requestId: "too-much",
    }),
  ).rejects.toThrow("exceeds the unpaid balance");
  expect(ledger.create).not.toHaveBeenCalled();
});

it("replays an identical close for the same cashier without updating the historical count", async () => {
  const { service, db, audit } = fixture();
  const closed = {
    id: "shift-a",
    businessId: "a",
    currency: "TRY",
    openingMinor: 100n,
    countedClosingMinor: 125n,
    expectedClosingMinor: 150n,
    closingVarianceMinor: -25n,
    closingVarianceReason: "Sayım farkı",
    openedAt: new Date(),
    closedAt: new Date(),
    closedById: user.id,
  };
  const update = vi.fn();
  db.cashShift = {
    findUniqueOrThrow: vi.fn().mockResolvedValue(closed),
    update,
  };
  vi.mocked(db.$queryRawUnsafe as () => Promise<unknown>).mockResolvedValue([
    { id: closed.id },
  ]);
  await expect(
    service.closeCashShift(user, "a", closed.id, "125", " Sayım farkı "),
  ).resolves.toMatchObject({
    id: closed.id,
    countedClosingMinor: "125",
    expectedClosingMinor: "150",
    closingVarianceMinor: "-25",
  });
  await expect(
    service.closeCashShift(user, "a", closed.id, "126", "Sayım farkı"),
  ).rejects.toThrow("already closed");
  await expect(
    service.closeCashShift(
      { ...user, id: "other" },
      "a",
      closed.id,
      "125",
      "Sayım farkı",
    ),
  ).rejects.toThrow("already closed");
  expect(update).not.toHaveBeenCalled();
  expect(audit.record).not.toHaveBeenCalled();
});

it("pages historical movements only inside the authorized shift and refuses a foreign cursor", async () => {
  const { service, db, permissions } = fixture();
  const createdAt = new Date("2026-12-05T08:00:00Z");
  const rows = Array.from({ length: 21 }, (_, index) => ({
    id: `row-${String(30 - index).padStart(2, "0")}`,
    businessId: "a",
    shiftId: "old",
    amountMinor: 35n,
    currency: "TRY",
    direction: "IN",
    reason: "Sayım",
    actorId: user.id,
    createdAt,
  }));
  const findMany = vi
    .fn()
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce([rows[20]]);
  const findFirst = vi
    .fn()
    .mockResolvedValueOnce(rows[19])
    .mockResolvedValue(null);
  db.cashShift = { findFirst: vi.fn().mockResolvedValue({ currency: "TRY" }) };
  db.cashDrawerMovement = { findMany, findFirst };
  const first = await service.cashShiftMovements(user, "a", "old");
  expect(first.items).toHaveLength(20);
  expect(first.nextCursor).toBe("row-11");
  const page = await service.cashShiftMovements(
    user,
    "a",
    "old",
    first.nextCursor!,
  );
  expect(page).toMatchObject({
    businessId: "a",
    shiftId: "old",
    nextCursor: null,
    items: [{ id: "row-10", amountMinor: "35" }],
  });
  expect(findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: {
        businessId: "a",
        shiftId: "old",
        OR: [
          { createdAt: { lt: createdAt } },
          { createdAt, id: { lt: "row-11" } },
        ],
      },
    }),
  );
  await expect(
    service.cashShiftMovements(user, "a", "old", "other-shift"),
  ).rejects.toMatchObject({ status: 400 });
  expect(findFirst).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: { businessId: "a", shiftId: "old", id: "other-shift" },
    }),
  );
  permissions.assertBusinessAccess.mockRejectedValueOnce(
    new Error("Forbidden"),
  );
  await expect(service.cashShiftMovements(user, "b", "old")).rejects.toThrow(
    "Forbidden",
  );
  expect(findMany).toHaveBeenCalledTimes(2);
});

describe("staff payment integrity API", () => {
  it("denies access before querying staff payment data", async () => {
    const { service, db, permissions } = fixture();
    permissions.assertBusinessAccess.mockRejectedValueOnce(new Error("denied"));
    await expect(service.staffPaymentIntegrity(user, "a")).rejects.toThrow(
      "denied",
    );
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("returns authorized currency-specific findings with an explicit period", async () => {
    const { service, db, permissions } = fixture();
    const query = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
    query.mockResolvedValueOnce([
      {
        currency: "TRY",
        earningCount: "2",
        commissionMismatchCount: "0",
        paymentMismatchCount: "1",
        unlinkedDrawerCount: "0",
      },
    ]);
    const result = await service.staffPaymentIntegrity(user, "a", 7);
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "financial:read",
    );
    expect(result).toMatchObject({
      businessId: "a",
      evidence: "RECORDED_PAYMENTS_ONLY",
      currencies: [{ currency: "TRY", paymentMismatchCount: "1" }],
    });
    expect(
      new Date(result.until).getTime() - new Date(result.from).getTime(),
    ).toBe(7 * 86_400_000);
    expect(query).toHaveBeenCalledWith(
      expect.any(String),
      "a",
      expect.any(Date),
      expect.any(Date),
    );
  });
});

it("reads retail ticket details only within the selected business", async () => {
  const { service, db, permissions } = fixture();
  const findFirst = vi.fn().mockResolvedValue(null);
  db.appointmentTicket = { findFirst };
  await expect(service.retailTicket(user, "a", "foreign")).rejects.toThrow(
    "Retail ticket not found",
  );
  expect(findFirst).toHaveBeenCalledExactlyOnceWith({
    where: { id: "foreign", businessId: "a", appointmentId: null },
    include: {
      lines: {
        orderBy: { position: "asc" },
        include: { returns: { select: { quantity: true } } },
      },
    },
  });
  expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
    user,
    "a",
    "financial:read",
  );
  permissions.assertBusinessAccess.mockRejectedValueOnce(
    new Error("Forbidden"),
  );
  await expect(service.retailTicket(user, "b", "foreign")).rejects.toThrow(
    "Forbidden",
  );
  expect(findFirst).toHaveBeenCalledTimes(1);
});

it("denies a cash refund above the locked drawer's expected cash before writing a reversal", async () => {
  const { service, db } = fixture();
  const raw = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
  raw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: "shift" }]);
  const ledger = db.financialLedgerEntry as {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  ledger.findFirst.mockResolvedValueOnce({
    id: "charge",
    businessId: "a",
    currency: "TRY",
    amountMinor: 500n,
    tenderMethod: "CASH",
  });
  Object.assign(ledger, { groupBy: vi.fn().mockResolvedValue([]) });
  db.cashDrawerMovement = { groupBy: vi.fn().mockResolvedValue([]) };
  db.cashShift = {
    findUniqueOrThrow: vi.fn().mockResolvedValue({
      id: "shift",
      businessId: "a",
      currency: "TRY",
      openingMinor: 100n,
    }),
  };
  await expect(
    service.refund(user, "a", {
      originalEntryId: "charge",
      amountMinor: 125n,
      idempotencyKey: "too-much",
      reason: "Refund",
    }),
  ).rejects.toThrow("Cash refund exceeds expected drawer cash");
  expect(ledger.create).not.toHaveBeenCalled();
});
it("checks ticket ownership before reading refund evidence", async () => {
  const { service, db, permissions } = fixture();
  const findFirst = vi.fn().mockResolvedValue(null);
  db.appointmentTicket = { findFirst };
  await expect(
    service.ticketRefundEvidence(user, "a", "foreign"),
  ).rejects.toThrow("Ticket not found");
  expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
    user,
    "a",
    "financial:read",
  );
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "foreign", businessId: "a" } }),
  );
});

describe("period revenue and manual tender comparison", () => {
  it("keeps the last 30 completed local days scoped and preserves exact amounts by currency", async () => {
    const { service, db } = fixture();
    const query = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
    query.mockResolvedValue([
      {
        currency: "TRY",
        grossRevenueMinor: "9007199254740993",
        refundsMinor: "1",
        commissionMinor: "2",
        platformFeeMinor: "3",
        count: "4",
      },
      {
        currency: "EUR",
        grossRevenueMinor: "100",
        refundsMinor: "0",
        commissionMinor: "0",
        platformFeeMinor: "0",
        count: "1",
      },
    ]);
    const result = await service.revenueSummary(user, "a");
    expect(result.totals).toMatchObject([
      { currency: "TRY", netRevenueMinor: "9007199254740987" },
      { currency: "EUR", netRevenueMinor: "100" },
    ]);
    expect(query.mock.calls[0]?.[1]).toBe("a");
    expect(
      query.mock.calls[0]?.[3].getTime() - query.mock.calls[0]?.[2].getTime(),
    ).toBe(30 * 86400000);
  });
  const input = {
    day: "2026-01-01",
    currency: "TRY",
    method: "POS" as const,
    collectedMinor: "1000",
    refundedMinor: "100",
    coverage: "COMPLETE" as const,
    basis: "GROSS_TRANSACTIONS" as const,
    evidenceId: "statement-1",
  };
  it("never presents matching manual inputs as verified external settlement", async () => {
    const { service, db } = fixture();
    const query = db.$queryRawUnsafe as ReturnType<typeof vi.fn>;
    query.mockResolvedValue([
      { collected: "1000", refunded: "100", unknownCount: "0" },
    ]);
    expect(
      await service.externalTenderComparison(user, "a", input),
    ).toMatchObject({
      status: "MANUAL_TOTALS_EQUAL",
      evidence: "OPERATOR_ENTERED_UNVERIFIED",
      collectionVarianceMinor: "0",
    });
    query.mockResolvedValue([
      { collected: "1000", refunded: "100", unknownCount: "1" },
    ]);
    expect(
      await service.externalTenderComparison(user, "a", input),
    ).toMatchObject({ status: "REVIEW_REQUIRED" });
    expect(
      await service.externalTenderComparison(user, "a", {
        ...input,
        basis: "NET_SETTLEMENT",
      }),
    ).toMatchObject({
      status: "INSUFFICIENT_EVIDENCE",
      collectionVarianceMinor: null,
    });
  });
  it("checks authorization and rejects invalid dates before reading the ledger", async () => {
    const { service, db, permissions } = fixture();
    await expect(
      service.externalTenderComparison(user, "a", {
        ...input,
        day: "2026-02-30",
      }),
    ).rejects.toThrow();
    permissions.assertBusinessAccess.mockRejectedValueOnce(new Error("Denied"));
    await expect(service.revenueSummary(user, "b")).rejects.toThrow("Denied");
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });
});

describe("idempotent cash opening", () => {
  it("returns the original closed shift without creating a new one", async () => {
    const { service, db } = fixture();
    const prior = {
      id: "old-shift",
      businessId: "a",
      openingMinor: 100n,
      currency: "TRY",
      openedById: user.id,
      openingRequestId: "open-1",
      closedAt: new Date(),
    };
    const create = vi.fn(),
      findUnique = vi.fn().mockResolvedValue(prior);
    db.cashShift = { create, findUnique };
    await expect(
      service.openCashShift(user, "a", "100", "TRY", "open-1"),
    ).resolves.toMatchObject({
      id: "old-shift",
      openingRequestId: "open-1",
      closedAt: prior.closedAt,
    });
    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: {
        businessId_openingRequestId: {
          businessId: "a",
          openingRequestId: "open-1",
        },
      },
    });
    expect(create).not.toHaveBeenCalled();
    await expect(
      service.openCashShift(user, "a", "101", "TRY", "open-1"),
    ).rejects.toThrow("already used");
    await expect(
      service.openCashShift(
        { ...user, id: "other" },
        "a",
        "100",
        "TRY",
        "open-1",
      ),
    ).rejects.toThrow("already used");
  });
  it("stores the key atomically on the new shift", async () => {
    const { service, db } = fixture();
    db.business = {
      findUnique: vi.fn().mockResolvedValue({ currency: "TRY" }),
    };
    const create = vi
      .fn()
      .mockImplementation(({ data }) => ({ id: "shift", ...data }));
    db.cashShift = { create, findUnique: vi.fn().mockResolvedValue(null) };
    await service.openCashShift(user, "a", "100", "TRY", "open-1");
    expect(create).toHaveBeenCalledExactlyOnceWith({
      data: {
        businessId: "a",
        openBusinessId: "a",
        openingMinor: 100n,
        currency: "TRY",
        openedById: user.id,
        openingRequestId: "open-1",
      },
    });
  });
});
