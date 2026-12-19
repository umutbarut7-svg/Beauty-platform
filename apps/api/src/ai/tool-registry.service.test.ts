import { describe, expect, it, vi } from "vitest";
import { ToolRegistry } from "./tool-registry.service.js";
function registry(
  search = vi.fn(),
  ledgerForecast = vi.fn(),
  dailyClose = vi.fn(),
) {
  return new ToolRegistry(
    { search } as never,
    { calculate: vi.fn() } as never,
    {
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      cancel: vi.fn(),
    } as never,
    { list: vi.fn(), get: vi.fn() } as never,
    { getCustomerBeautyContext: vi.fn() } as never,
    { readModel: vi.fn() } as never,
    {
      metrics: vi.fn(),
      insights: vi.fn(),
      opportunities: vi.fn(),
      risks: vi.fn(),
      recommendations: vi.fn(),
    } as never,
    {
      overview: vi.fn(),
      gaps: vi.fn(),
      demand: vi.fn(),
      capacity: vi.fn(),
      opportunities: vi.fn(),
    } as never,
    { business: { findFirst: vi.fn() } } as never,
    { lowStockOverview: vi.fn() } as never,
    { ledgerForecast, dailyClose } as never,
    { completedBookingSummary: vi.fn() } as never,
  );
}
describe("tool registry", () => {
  it("registers only bounded read/write tools and confirms every booking mutation", () => {
    const tools = registry().list();
    expect(tools.map((x) => x.name)).toEqual(
      expect.arrayContaining([
        "discovery.search",
        "availability.check",
        "business.get",
        "booking.get",
        "booking.create",
        "booking.modify",
        "booking.cancel",
      ]),
    );
    expect(
      tools
        .filter((x) => x.operationType === "WRITE")
        .every((x) => x.requiresConfirmation),
    ).toBe(true);
    expect(tools.every((x) => x.timeoutMs > 0)).toBe(true);
  });
  it("rejects undeclared and non-scalar arguments", () => {
    const value = registry();
    const tool = value.get("discovery.search");
    expect(() => value.validate(tool, { sql: "DROP TABLE" })).toThrow(
      "Invalid tool arguments",
    );
    expect(() => value.validate(tool, { query: { raw: "x" } })).toThrow(
      "Invalid tool argument value",
    );
  });
  it("validates assistant service discovery against the same bounded query DTO", async () => {
    const search = vi.fn();
    const tool = registry(search).get("discovery.search");
    await expect(
      tool.execute({ service: "saç kesimi", limit: 500 }, {} as never),
    ).rejects.toThrow("Invalid discovery tool arguments");
    expect(search).not.toHaveBeenCalled();
    await tool.execute(
      { service: "saç kesimi", entityType: "SERVICE", limit: 20 },
      {} as never,
    );
    expect(search).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        service: "saç kesimi",
        entityType: "SERVICE",
        limit: 20,
      }),
    );
  });
  it("reports cash counts without exposing drawer amounts or operator names", async () => {
    const dailyClose = vi.fn().mockResolvedValue({
      day: "2026-12-16",
      totals: [{ operatingExpenseMinor: "1234" }],
      shifts: [
        { closedAt: null, openingMinor: "9999" },
        {
          closedAt: "2026-12-16T12:00:00Z",
          closingVarianceMinor: "0",
          closedByName: "Hidden",
        },
        { closedAt: "2026-12-16T12:00:00Z", closingVarianceMinor: "-5" },
      ],
    });
    const registryWithClose = registry(vi.fn(), vi.fn(), dailyClose);
    const tool = registryWithClose.get("financial.daily_close_status");
    const user = {
      id: "owner",
      email: "owner@test",
      role: "BUSINESS_OWNER",
    } as const;
    expect(tool.operationType).toBe("READ");
    expect(() =>
      registryWithClose.validate(tool, { businessId: "other" }),
    ).toThrow();
    await expect(
      tool.execute({}, { user, businessId: "b", sessionId: "s" }),
    ).resolves.toEqual({
      day: "2026-12-16",
      open: 1,
      balanced: 1,
      discrepancy: 1,
      netExpenseRecorded: true,
    });
    expect(dailyClose).toHaveBeenCalledOnce();
    expect(dailyClose).toHaveBeenCalledWith(user, "b");
  });
  it("summarizes tenant ledger projections without leaking financial values", async () => {
    const ledgerForecast = vi.fn().mockResolvedValue({
      horizonDays: 30,
      forecasts: [
        {
          currency: "TRY",
          status: "AVAILABLE",
          operatingExpenseProjection: { netAfterExpenseMinor: "-123456789012" },
        },
        {
          currency: "USD",
          status: "AVAILABLE",
          operatingExpenseProjection: null,
        },
        { currency: "EUR", status: "INSUFFICIENT_DATA" },
      ],
    });
    const tools = registry(vi.fn(), ledgerForecast);
    const tool = tools.get("financial.forecast_summary");
    const user = {
      id: "owner",
      email: "owner@test",
      role: "BUSINESS_OWNER",
    } as const;
    expect(tool.operationType).toBe("READ");
    expect(tool.requiresConfirmation).toBe(false);
    expect(() =>
      tools.validate(tool, { businessId: "another-business" }),
    ).toThrow("Invalid tool arguments");
    expect(
      await tool.execute(
        {},
        { user, businessId: "own-business", sessionId: "session-1" },
      ),
    ).toEqual({
      horizonDays: 30,
      hasMore: false,
      currencies: [
        { currency: "TRY", status: "AVAILABLE", expenseStatus: "NEGATIVE" },
        {
          currency: "USD",
          status: "AVAILABLE",
          expenseStatus: "INSUFFICIENT_DATA",
        },
        { currency: "EUR", status: "INSUFFICIENT_DATA" },
      ],
    });
    expect(ledgerForecast).toHaveBeenCalledExactlyOnceWith(
      user,
      "own-business",
      30,
    );
  });
  it("keeps intelligence agent tools read-only and tenant-bound", async () => {
    const value = registry();
    const names = [
      "business_intelligence.metrics",
      "business_intelligence.insights",
      "business_intelligence.opportunities",
      "business_intelligence.risks",
      "business_intelligence.recommendations",
      "marketplace.liquidity",
      "marketplace.supply_gaps",
      "marketplace.demand",
      "marketplace.capacity",
      "marketplace.supply_opportunities",
    ];
    const identity = {
      businessId: "tenant-a",
      user: { id: "owner", email: "owner@test", role: "BUSINESS_OWNER" },
    } as const;
    for (const name of names) {
      const tool = value.get(name);
      expect(tool.operationType).toBe("READ");
      expect(tool.requiresConfirmation).toBe(false);
      expect(tool.inputKeys).toEqual(
        name === "marketplace.liquidity" ? ["window"] : [],
      );
      await tool.execute({}, { ...identity, sessionId: "session-1" });
    }
  });
});
