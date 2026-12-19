import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import {
  accountingExport,
  aiCostOverview,
  financeIntegrity,
  financialForecast,
  dailyClose,
  MvpApiClient,
} from "@beauty-platform/types";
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
  throw new Error("Forecast acceptance requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("projects isolated historical ledger receipts through the full authenticated API", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const owner = await db.user.create({
    data: {
      email: "forecast-owner-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const outsider = await db.user.create({
    data: {
      email: "forecast-other-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const timezone = "Europe/Istanbul";
  const today = DateTime.now().setZone(timezone).startOf("day");
  const date = (daysAgo: number) =>
    today.minus({ days: daysAgo }).plus({ hours: 12 }).toJSDate();
  const business = await db.business.create({
    data: {
      name: "Synthetic forecast salon",
      slug: "forecast-" + key,
      timezone,
      createdAt: date(90),
    },
  });
  const other = await db.business.create({
    data: {
      name: "Synthetic other salon",
      slug: "forecast-other-" + key,
      timezone,
      createdAt: date(90),
    },
  });
  const newcomer = await db.business.create({
    data: {
      name: "Synthetic new salon",
      slug: "forecast-new-" + key,
      timezone,
      createdAt: date(10),
    },
  });
  await db.businessMember.createMany({
    data: [
      { businessId: business.id, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: newcomer.id, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: other.id, userId: outsider.id, role: "BUSINESS_OWNER" },
    ],
  });
  const entries = [
    [business.id, 45, "TRY", "CHARGE", 30000n],
    [business.id, 15, "TRY", "CHARGE", 30000n],
    [business.id, 15, "TRY", "REFUND", 6000n],
    [business.id, 45, "TRY", "COMMISSION", 2000n],
    [business.id, 15, "TRY", "PLATFORM_FEE", 1000n],
    [business.id, 45, "USD", "CHARGE", 6000n],
    [business.id, 15, "USD", "CHARGE", 6000n],
    [business.id, 15, "EUR", "CHARGE", 9000n],
    [business.id, 61, "TRY", "CHARGE", 900000n],
    [business.id, 0, "TRY", "CHARGE", 900000n],
    [other.id, 45, "TRY", "CHARGE", 900000n],
    [other.id, 15, "TRY", "CHARGE", 900000n],
    [newcomer.id, 5, "TRY", "CHARGE", 900000n],
  ] as const;
  await db.financialLedgerEntry.createMany({
    data: entries.map(
      ([businessId, day, currency, type, amountMinor], index) => ({
        businessId,
        currency,
        type,
        amountMinor,
        createdAt: date(day),
        sourceType: "CI_FORECAST",
        sourceId: key + "-" + index,
        idempotencyKey: key + "-" + index,
        reason: "Synthetic historical ledger evidence",
      }),
    ),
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
    const anonymous = new MvpApiClient(base);
    await manager.signIn("login", owner.email, password);
    await foreign.signIn("login", outsider.email, password);
    await expect(
      financialForecast.readForecast(anonymous, business.id, 30),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      financialForecast.readForecast(foreign, business.id, 30),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      manager.request(
        "/businesses/" +
          business.id +
          "/financial/ledger-forecast?horizonDays=0",
      ),
    ).rejects.toMatchObject({ status: 400 });

    const count = await db.financialLedgerEntry.count({
      where: { businessId: business.id },
    });
    for (const horizon of financialForecast.FORECAST_HORIZONS) {
      const forecast = await financialForecast.readForecast(
        manager,
        business.id,
        horizon,
      );
      expect(forecast.horizonDays).toBe(horizon);
      expect(forecast.fullHistoryPossible).toBe(true);
      expect(forecast.historyStart).toBe(
        today.minus({ days: 60 }).toJSDate().toISOString(),
      );
      expect(forecast.historyEndExclusive).toBe(today.toJSDate().toISOString());
      expect(forecast.forecasts).toEqual([
        { currency: "EUR", status: "INSUFFICIENT_DATA" },
        {
          currency: "TRY",
          status: "AVAILABLE",
          grossRevenueMinor: String(horizon * 1000),
          refundsMinor: String(horizon * 100),
          feesMinor: String(horizon * 50),
          netRevenueMinor: String(horizon * 850),
          operatingExpenseProjection: null,
        },
        {
          currency: "USD",
          status: "AVAILABLE",
          grossRevenueMinor: String(horizon * 200),
          refundsMinor: "0",
          feesMinor: "0",
          netRevenueMinor: String(horizon * 200),
          operatingExpenseProjection: null,
        },
      ]);
    }
    const raw = await manager.request(
      "/businesses/" +
        business.id +
        "/financial/ledger-forecast?horizonDays=30",
    );
    expect(raw).toMatchObject({
      coverage: "NOT_VERIFIED",
      method: "HISTORICAL_DAILY_AVERAGE_LOCAL",
      timezone,
      historyDays: 60,
    });
    const insufficient = await financialForecast.readForecast(
      manager,
      newcomer.id,
      30,
    );
    expect(insufficient.fullHistoryPossible).toBe(false);
    expect(insufficient.forecasts).toEqual([]);
    expect(
      await db.financialLedgerEntry.count({
        where: { businessId: business.id },
      }),
    ).toBe(count);
    const exportedDay = today.minus({ days: 15 }).toISODate()!;
    const shift = await db.cashShift.create({
      data: {
        businessId: business.id,
        currency: "TRY",
        openingMinor: 1000n,
        expectedClosingMinor: 1100n,
        countedClosingMinor: 1099n,
        closingVarianceMinor: -1n,
        closingVarianceReason: "Synthetic count difference",
        openedAt: date(15),
        closedAt: date(15),
        openedById: owner.id,
        closedById: owner.id,
      },
    });
    await db.cashDrawerMovement.create({
      data: {
        businessId: business.id,
        shiftId: shift.id,
        currency: "TRY",
        direction: "IN",
        amountMinor: 100n,
        actorId: owner.id,
        requestId: key,
        reason: "Private fixture text",
        createdAt: date(15),
      },
    });
    const exportScope = {
      businessId: business.id,
      from: exportedDay,
      through: exportedDay,
    };
    await expect(
      accountingExport.readAccountingExport(foreign, exportScope),
    ).rejects.toMatchObject({ status: 403 });
    const report = await accountingExport.readAccountingExport(
      manager,
      exportScope,
    );
    expect(report.rowCount).toBe(7);
    expect(report.csv).toContain('"DRAWER"');
    const exportedRows = report.csv.split("\r\n");
    const close = exportedRows.find((row) =>
      row.startsWith(`"CLOSED_SHIFT","${shift.id}"`),
    );
    expect(close?.split(",")[7]).toBe(`"${shift.id}"`);
    expect(report.csv).toContain('"-1"');
    expect(report.csv).toContain('"USD"');
    expect(report.csv).not.toContain("900000");
    expect(report.csv).not.toContain("Private fixture text");
    expect(
      await db.auditLog.count({
        where: {
          businessId: business.id,
          actorId: owner.id,
          action: "financial.accounting_export",
        },
      }),
    ).toBe(1);
    const incompleteDay = today.toISODate()!;
    await expect(
      accountingExport.readAccountingExport(manager, {
        businessId: business.id,
        from: incompleteDay,
        through: incompleteDay,
      }),
    ).rejects.toMatchObject({ status: 400 });
    const expenseRoute =
      "/businesses/" + business.id + "/financial/operating-expenses";
    const expense = {
      requestId: randomUUID(),
      category: "SUPPLIES",
      day: exportedDay,
      amountMinor: "12345",
      memo: "Private synthetic expense",
    };
    await expect(
      foreign.request(expenseRoute, "POST", expense),
    ).rejects.toMatchObject({ status: 403 });
    await expect(manager.request(expenseRoute)).rejects.toMatchObject({
      status: 400,
    });
    const [firstExpense, replayedExpense] = await Promise.all([
      manager.request<{ id: string }>(expenseRoute, "POST", expense),
      manager.request(expenseRoute, "POST", expense),
    ]);
    expect(replayedExpense).toEqual(firstExpense);
    await expect(
      manager.request(expenseRoute, "POST", {
        ...expense,
        amountMinor: "12346",
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      db.operatingExpense.create({
        data: {
          businessId: business.id,
          currency: "TRY",
          day: incompleteDay,
          category: "SUPPLIES",
          reversalOfId: firstExpense.id,
          requestId: randomUUID(),
          actorId: owner.id,
          memo: "Invalid direct reversal",
          amountMinor: 1n,
        },
      }),
    ).rejects.toThrow(/reversal must match its original/);
    const reverse = "/" + firstExpense.id + "/reverse";
    const reversal = { requestId: randomUUID(), memo: "Synthetic correction" };
    await expect(
      manager.request(
        "/businesses/" +
          newcomer.id +
          "/financial/operating-expenses" +
          reverse,
        "POST",
        reversal,
      ),
    ).rejects.toMatchObject({ status: 404 });
    const reversed = await manager.request(
      expenseRoute + reverse,
      "POST",
      reversal,
    );
    expect(reversed).toMatchObject({
      reversalOfId: firstExpense.id,
      amountMinor: "12345",
      day: incompleteDay,
    });
    expect(
      await manager.request(expenseRoute + reverse, "POST", reversal),
    ).toEqual(reversed);
    await expect(
      manager.request(expenseRoute + reverse, "POST", {
        ...reversal,
        requestId: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await manager.request(expenseRoute + "?day=" + exportedDay),
    ).toMatchObject({
      records: [{ id: firstExpense.id, reversed: true }],
      nextCursor: null,
    });
    await expect(
      db.operatingExpense.update({
        where: { id: firstExpense.id },
        data: { memo: "Changed" },
      }),
    ).rejects.toThrow(/append-only/);
    expect(
      await db.auditLog.count({
        where: { businessId: business.id, resourceType: "OperatingExpense" },
      }),
    ).toBe(2);
    expect(
      await db.financialLedgerEntry.count({
        where: { businessId: business.id },
      }),
    ).toBe(count);
    expect(
      await db.cashDrawerMovement.count({ where: { businessId: business.id } }),
    ).toBe(1);
    const withExpenses = await accountingExport.readAccountingExport(
      manager,
      exportScope,
    );
    expect(withExpenses.rowCount).toBe(8);
    expect(withExpenses.csv).toContain('"EXPENSE"');
    expect(withExpenses.csv).toContain('"12345"');
    expect(withExpenses.csv).not.toContain(expense.memo);
    const oldExpense = await manager.request<{ id: string }>(
      expenseRoute,
      "POST",
      {
        ...expense,
        day: today.minus({ days: 45 }).toISODate(),
        requestId: randomUUID(),
        amountMinor: "6000",
      },
    );
    await db.operatingExpense.create({
      data: {
        businessId: business.id,
        requestId: randomUUID(),
        actorId: owner.id,
        currency: "TRY",
        day: today.minus({ days: 42 }).toISODate()!,
        category: "SUPPLIES",
        amountMinor: 6000n,
        memo: "Historical synthetic correction",
        reversalOfId: oldExpense.id,
      },
    });
    await foreign.request(
      "/businesses/" + other.id + "/financial/operating-expenses",
      "POST",
      {
        ...expense,
        requestId: randomUUID(),
        amountMinor: "900000",
      },
    );
    const expenseForecast = await financialForecast.readForecast(
      manager,
      business.id,
      30,
    );
    expect(expenseForecast.forecasts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          currency: "TRY",
          netRevenueMinor: "25500",
          operatingExpenseProjection: {
            expenseMinor: "6172",
            netAfterExpenseMinor: "19328",
          },
        }),
        expect.objectContaining({
          currency: "USD",
          operatingExpenseProjection: null,
        }),
      ]),
    );
    const overnightShift = await db.cashShift.create({
      data: {
        businessId: business.id,
        currency: "TRY",
        openingMinor: 500n,
        expectedClosingMinor: 515n,
        countedClosingMinor: 515n,
        closingVarianceMinor: 0n,
        openedAt: date(18),
        closedAt: today.minus({ days: 16 }).toJSDate(),
        openedById: owner.id,
        closedById: owner.id,
      },
    });
    await db.cashShift.create({
      data: {
        businessId: other.id,
        currency: "TRY",
        openingMinor: 400n,
        expectedClosingMinor: 400n,
        countedClosingMinor: 400n,
        closingVarianceMinor: 0n,
        openedAt: date(18),
        closedAt: date(16),
        openedById: outsider.id,
        closedById: outsider.id,
      },
    });
    const overlapping = await dailyClose.readDailyClose(
      manager,
      business.id,
      today.minus({ days: 17 }).toISODate()!,
    );
    expect(overlapping.completedThrough).toBe(
      today.minus({ days: 1 }).toISODate(),
    );
    const currentDay = await dailyClose.readDailyClose(manager, business.id);
    expect(currentDay.day).toBe(today.toISODate());
    expect(currentDay.completedThrough).toBe(
      today.minus({ days: 1 }).toISODate(),
    );
    expect(overlapping.shifts).toEqual([
      expect.objectContaining({
        id: overnightShift.id,
        carriedIn: true,
        closed: false,
        countedClosingMinor: null,
        closedByName: null,
      }),
    ]);
    const closesAtMidnight = await dailyClose.readDailyClose(
      manager,
      business.id,
      today.minus({ days: 16 }).toISODate()!,
    );
    expect(closesAtMidnight.shifts).toEqual([
      expect.objectContaining({
        id: overnightShift.id,
        carriedIn: true,
        closed: true,
        countedClosingMinor: "515",
        closingVarianceMinor: "0",
      }),
    ]);
    await expect(
      dailyClose.readDailyClose(
        manager,
        business.id,
        today.plus({ days: 1 }).toISODate()!,
      ),
    ).rejects.toMatchObject({ status: 400 });
    const earningStaff = await db.staff.create({
      data: {
        businessId: business.id,
        firstName: "Private",
        lastName: "Name",
        displayName: "Private Staff Name",
      },
    });
    const cashEarning = "earning-" + randomUUID();
    const bankEarning = "earning-" + randomUUID();
    await db.staffEarning.createMany({
      data: [
        { id: cashEarning, amountMinor: 15n, createdAt: date(15) },
        { id: bankEarning, amountMinor: 18n, createdAt: date(20) },
      ].map((entry) => ({
        ...entry,
        businessId: business.id,
        staffId: earningStaff.id,
        currency: "TRY",
        actorId: owner.id,
        reason: "Private accrual reason",
        requestId: randomUUID(),
      })),
    });
    const staffCashDrawer = await db.cashDrawerMovement.create({
      data: {
        businessId: business.id,
        shiftId: shift.id,
        currency: "TRY",
        direction: "OUT",
        amountMinor: 15n,
        actorId: owner.id,
        requestId: randomUUID(),
        reason: "Private movement reason",
        createdAt: date(15),
      },
    });
    await db.staffEarningPayment.createMany({
      data: [
        {
          earningId: cashEarning,
          method: "CASH",
          drawerId: staffCashDrawer.id,
          reference: "Private cash receipt",
        },
        {
          earningId: bankEarning,
          method: "BANK_TRANSFER",
          drawerId: null,
          reference: "Private bank receipt",
        },
      ].map((entry) => ({
        ...entry,
        businessId: business.id,
        actorId: owner.id,
        createdAt: date(15),
      })),
    });
    const withStaff = await accountingExport.readAccountingExport(
      manager,
      exportScope,
    );
    expect(withStaff.rowCount).toBe(12);
    expect(withStaff.csv).toContain('"STAFF_ACCRUAL","' + cashEarning);
    expect(withStaff.csv).not.toContain('"STAFF_ACCRUAL","' + bankEarning);
    const cashPaymentCsv = withStaff.csv
      .split("\r\n")
      .find((line) => line.startsWith('"STAFF_PAYMENT","' + cashEarning));
    expect(cashPaymentCsv).toContain('"CASH","15"');
    expect(cashPaymentCsv).toContain('"' + staffCashDrawer.id + '"');
    const bankPaymentCsv = withStaff.csv
      .split("\r\n")
      .find((line) => line.startsWith('"STAFF_PAYMENT","' + bankEarning));
    expect(bankPaymentCsv).toContain('"BANK_TRANSFER","18"');
    expect(withStaff.csv).not.toContain("Private");
    await expect(
      financeIntegrity.readFinanceIntegrity(foreign, business.id, 30),
    ).rejects.toMatchObject({ status: 403 });
    const integrity = await financeIntegrity.readFinanceIntegrity(
      manager,
      business.id,
      30,
    );
    expect(integrity.refunds.status).toBe("REVIEW_REQUIRED");
    expect(integrity.refunds.findings.map((row) => row.count)).toEqual([
      "0",
      "1",
      "0",
    ]);
    expect(integrity.staff.currencies).toEqual([
      expect.objectContaining({
        currency: "TRY",
        earningCount: "2",
        status: "REVIEW_REQUIRED",
        findings: [
          expect.objectContaining({ count: "0" }),
          expect.objectContaining({ count: "1" }),
          expect.objectContaining({ count: "0" }),
        ],
      }),
    ]);
    const emptyIntegrity = await financeIntegrity.readFinanceIntegrity(
      manager,
      newcomer.id,
      7,
    );
    expect(emptyIntegrity.refunds.status).toBe("INSUFFICIENT_DATA");
    expect(emptyIntegrity.staff.currencies).toEqual([]);
    const charge = await db.financialLedgerEntry.findFirstOrThrow({
      where: { businessId: business.id, idempotencyKey: key + "-0" },
    });
    const refund = await db.financialLedgerEntry.findFirstOrThrow({
      where: { businessId: business.id, idempotencyKey: key + "-2" },
    });
    await db.refundRecord.create({
      data: {
        businessId: business.id,
        originalEntryId: charge.id,
        ledgerEntryId: refund.id,
        currency: refund.currency,
        amountMinor: refund.amountMinor,
        idempotencyKey: key,
        reason: "Private refund reason",
        actorId: owner.id,
        createdAt: refund.createdAt,
      },
    });
    const linkedReport = await accountingExport.readAccountingExport(
      manager,
      exportScope,
    );
    const refundRow = linkedReport.csv
      .split("\r\n")
      .find((row) => row.startsWith(`"LEDGER","${refund.id}"`));
    expect(refundRow?.split(",")[15]).toBe(`"${charge.id}"`);
    expect(linkedReport.csv).not.toContain("Private refund reason");
    const syntheticProvider = "CI-" + key;
    const market = await db.market.create({
      data: { key: syntheticProvider, countryCode: "TR" },
    });
    const rate = await db.aICostConfiguration.create({
      data: {
        marketId: market.id,
        provider: syntheticProvider,
        model: "synthetic",
        version: 1,
        currency: "USD",
        inputPerMillionMinor: 2n,
        outputPerMillionMinor: 0n,
        toolExecutionMinor: 0n,
        effectiveFrom: date(90),
      },
    });
    await db.aIProviderBudget.create({
      data: {
        provider: syntheticProvider,
        currency: "USD",
        limitMicroMinor: 50000n,
      },
    });
    await db.aICostReceipt.createMany({
      data: [
        { businessId: business.id, day: 1, tokens: 12n },
        { businessId: business.id, day: 32, tokens: 4000n },
        { businessId: other.id, day: 1, tokens: 5000n },
      ].map((row) => ({
        businessId: row.businessId,
        eventId: randomUUID(),
        currency: "USD",
        configurationId: rate.id,
        inputTokens: row.tokens,
        outputTokens: 0n,
        toolExecutions: 0n,
        occurredAt: date(row.day),
        inputPerMillionMinor: 2n,
        outputPerMillionMinor: 0n,
        toolExecutionMinor: 0n,
        costMicroMinor: row.tokens * 2n,
      })),
    });
    await db.aIProviderCall.createMany({
      data: [
        { tenant: business.id, state: "UNKNOWN", amount: 16384n },
        { tenant: business.id, state: "RESERVED", amount: 81n },
        { tenant: business.id, state: "CANCELLED", amount: 999n },
        { tenant: other.id, state: "UNKNOWN", amount: 40000n },
        { tenant: null, state: "UNKNOWN", amount: 1234n },
      ].map(({ tenant, state, amount }) => ({
        businessId: tenant,
        state: state as "UNKNOWN" | "RESERVED" | "CANCELLED",
        eventId: randomUUID(),
        provider: syntheticProvider,
        currency: "USD",
        configurationId: rate.id,
        model: "synthetic",
        actorKey: "a".repeat(64),
        inputPerMillionMinor: 2n,
        outputPerMillionMinor: 0n,
        estimatedMicroMinor: amount,
        createdAt: date(40),
      })),
    });
    await expect(
      aiCostOverview.readAICostOverview(foreign, business.id),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      aiCostOverview.readAICostOverview(anonymous, business.id),
    ).rejects.toMatchObject({ status: 401 });
    const aiReport = await aiCostOverview.readAICostOverview(
      manager,
      business.id,
    );
    expect(aiReport.costs).toEqual([
      { currency: "USD", costMicroMinor: "24", receiptCount: "1" },
    ]);
    expect(aiReport.pending).toEqual([
      {
        currency: "USD",
        state: "RESERVED",
        estimatedMicroMinor: "81",
        callCount: "1",
      },
      {
        currency: "USD",
        state: "UNKNOWN",
        estimatedMicroMinor: "16384",
        callCount: "1",
      },
    ]);
    expect(
      aiCostOverview.formatCost(aiReport.costs[0]!.costMicroMinor, "USD"),
    ).toBe("0,00000024 USD");
    await manager.logout();
    await foreign.logout();
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
