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
    appointmentTicket: { findUnique: vi.fn().mockResolvedValue(null) },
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

it("reports a business-local month with exact tender, refund, fee and drawer totals by currency", async () => {
  const { service, db, permissions } = fixture();
  db.business = {
    findUnique: vi
      .fn()
      .mockResolvedValue({ currency: "EUR", timezone: "Europe/Berlin" }),
  };
  const entries = vi.fn().mockResolvedValue([
    {
      currency: "EUR",
      type: "CHARGE",
      tenderMethod: "POS",
      actorId: user.id,
      _sum: { amountMinor: 10000n },
    },
    {
      currency: "EUR",
      type: "REFUND",
      tenderMethod: "POS",
      actorId: user.id,
      _sum: { amountMinor: 500n },
    },
    {
      currency: "EUR",
      type: "COMMISSION",
      tenderMethod: null,
      actorId: user.id,
      _sum: { amountMinor: 250n },
    },
    {
      currency: "EUR",
      type: "PLATFORM_FEE",
      tenderMethod: null,
      actorId: null,
      _sum: { amountMinor: 50n },
    },
    {
      currency: "TRY",
      type: "CHARGE",
      tenderMethod: "CASH",
      actorId: user.id,
      _sum: { amountMinor: 20000n },
    },
  ]);
  db.financialLedgerEntry = { groupBy: entries };
  db.cashDrawerMovement = {
    groupBy: vi.fn().mockResolvedValue([
      {
        currency: "TRY",
        direction: "OUT",
        actorId: user.id,
        _sum: { amountMinor: 150n },
      },
    ]),
  };
  db.promotionRedemption = {
    groupBy: vi
      .fn()
      .mockResolvedValue([{ currency: "EUR", _sum: { amountMinor: 1000n } }]),
  };
  db.appointmentTicket = { groupBy: vi.fn().mockResolvedValue([]) };
  const findShifts = vi.fn();
  db.cashShift = { findMany: findShifts };
  db.staff = { findMany: vi.fn().mockResolvedValue([]) };
  const report = await service.monthlyClose(user, "a", "2026-03");
  expect(report).toMatchObject({
    businessId: "a",
    month: "2026-03",
    shifts: [],
    totals: [
      {
        currency: "EUR",
        netMinor: "9200",
        refundedMinor: "500",
        commissionMinor: "250",
        platformFeeMinor: "50",
        discountMinor: "1000",
        tenders: expect.arrayContaining([
          { method: "POS", collectedMinor: "10000", refundedMinor: "500" },
        ]),
      },
      {
        currency: "TRY",
        netMinor: "20000",
        cashInMinor: "0",
        cashOutMinor: "150",
      },
    ],
  });
  expect(entries).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        businessId: "a",
        createdAt: {
          gte: new Date("2026-02-28T23:00:00Z"),
          lt: new Date("2026-03-31T22:00:00Z"),
        },
      }),
    }),
  );
  expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
    user,
    "a",
    "financial:read",
  );
  expect(findShifts).not.toHaveBeenCalled();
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
    const products = [{ productId: "retail", quantity: 2 }];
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
