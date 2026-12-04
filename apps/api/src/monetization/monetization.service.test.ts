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

it("opens one currency-bound cash shift and closes only the authorized active record", async () => {
  const { service, db, permissions } = fixture();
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
  const updateManyAndReturn = vi
    .fn()
    .mockResolvedValueOnce([
      { ...open, countedClosingMinor: 2350n, closedAt: new Date() },
    ])
    .mockResolvedValueOnce([]);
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
  db.cashShift = { create, updateManyAndReturn, update };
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
  ).resolves.toMatchObject({
    countedClosingMinor: "2350",
    expectedClosingMinor: "2550",
    closingVarianceMinor: "-200",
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
    data: { expectedClosingMinor: 2550n, closingVarianceMinor: -200n },
  });
  expect(updateManyAndReturn).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: "shift-1", businessId: "a", openBusinessId: "a" },
      data: expect.objectContaining({
        openBusinessId: null,
        countedClosingMinor: 2350n,
        closedById: user.id,
      }),
    }),
  );
  await expect(
    service.closeCashShift(user, "a", "shift-1", "2350"),
  ).rejects.toThrow("Cash shift is not open");
  permissions.assertBusinessAccess.mockRejectedValueOnce(
    new Error("Forbidden"),
  );
  await expect(
    service.closeCashShift(user, "b", "shift-1", "2350"),
  ).rejects.toThrow("Forbidden");
  expect(updateManyAndReturn).toHaveBeenCalledTimes(2);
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
    currency: "TRY",
    amountMinor: 500n,
    tenderMethod: "CASH",
    cashShiftId: "older-shift",
  });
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
