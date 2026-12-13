import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { GlobalizationEngine } from "../globalization/globalization-engine.service.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { StaffPerformanceService } from "./staff-performance.service.js";

const user = {
  id: "operator",
  email: "operator@example.test",
  role: "BUSINESS_OWNER" as const,
};

describe("staff performance", () => {
  it("keeps earnings estimates currency-scoped and ignores later rates on historical services", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        { staffId: "staff-a", status: "COMPLETED", count: 5 },
      ])
      .mockResolvedValueOnce([
        {
          staffId: "staff-a",
          currency: "TRY",
          basisPoints: 1250,
          count: 1,
          value: new Prisma.Decimal("120"),
        },
        {
          staffId: "staff-a",
          currency: "TRY",
          basisPoints: null,
          count: 1,
          value: new Prisma.Decimal("80"),
        },
        {
          staffId: "staff-a",
          currency: "EUR",
          basisPoints: 1000,
          count: 3,
          value: new Prisma.Decimal("0.05"),
        },
      ])
      .mockResolvedValueOnce([{ staffId: "staff-a", basisPoints: 7500 }])
      .mockResolvedValueOnce([
        {
          staffId: "staff-a",
          currency: "TRY",
          accruedMinor: "2500",
          paidMinor: "1000",
          unpaidMinor: "1500",
          productMinor: "500",
        },
      ]);
    const db = {
      business: {
        findUnique: vi.fn().mockResolvedValue({ timezone: "Europe/Istanbul" }),
      },
      staff: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: "staff-a", displayName: "Ada", isActive: true },
          ]),
      },
      $queryRawUnsafe: query,
      $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
    };
    const permissions = { assertBusinessAccess: vi.fn() };
    const service = new StaffPerformanceService(
      db as never,
      permissions as never,
      new MonetizationEngine(new GlobalizationEngine()),
    );
    const result = await service.report(user, "salon", "2026-12");
    expect(query.mock.calls[0]?.slice(1)).toEqual([
      "salon",
      new Date("2026-11-30T21:00:00.000Z"),
      new Date("2026-12-31T21:00:00.000Z"),
    ]);
    expect(result.rows[0]).toMatchObject({
      completed: 5,
      currentRate: { basisPoints: 7500 },
      posted: [
        {
          currency: "TRY",
          accruedMinor: "2500",
          paidMinor: "1000",
          unpaidMinor: "1500",
          productMinor: "500",
        },
      ],
      totals: [
        {
          currency: "EUR",
          completedServiceMinor: "15",
          commissionPreviewMinor: "3",
          withoutRate: 0,
        },
        {
          currency: "TRY",
          completedServiceMinor: "20000",
          commissionPreviewMinor: "1500",
          withoutRate: 1,
        },
      ],
    });
  });
});
