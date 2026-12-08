import { describe, expect, it } from "vitest";
import {
  calculateOperatingProfit,
  categories,
  type ProfitCoverage,
  type ProfitEntry,
  type ProfitScope,
} from "./operating-profit.js";

const scope: ProfitScope = {
  businessId: "a",
  currency: "TRY",
  start: new Date("2026-12-01T00:00:00Z"),
  end: new Date("2027-01-01T00:00:00Z"),
  basis: "ACCRUAL_EXCLUDING_INDIRECT_TAX",
};

const complete: ProfitCoverage[] = categories.map((category) => ({
  ...scope,
  category,
  status: "VERIFIED_COMPLETE",
  evidenceId: "coverage:" + category,
}));

function entry(
  category: ProfitEntry["category"],
  amountMinor: bigint,
  sourceKey: string,
  direction: ProfitEntry["direction"] = "INCREASE",
): ProfitEntry {
  return {
    businessId: scope.businessId,
    currency: scope.currency,
    basis: scope.basis,
    recognizedAt: scope.start,
    category,
    amountMinor,
    sourceKey,
    direction,
  };
}

describe("operating profit", () => {
  it("calculates profit only with complete recognized revenue and expenses", () => {
    const entries = [
      entry("RECOGNIZED_REVENUE", 10000n, "sale"),
      entry("REVENUE_RETURNS", 1000n, "return"),
      entry("PRODUCT_COST", 2000n, "cost"),
      entry("STAFF_ACCRUAL", 1500n, "earning"),
      entry("PAYMENT_AND_PLATFORM_FEES", 500n, "fee"),
      entry("OTHER_OPERATING_EXPENSE", 1000n, "rent"),
      entry("PRODUCT_COST", 500n, "cost-reversal", "DECREASE"),
    ];
    expect(calculateOperatingProfit(scope, entries, complete)).toMatchObject({
      status: "CALCULATED",
      operatingProfitMinor: "4500",
      missingCategories: [],
    });
  });

  it("withholds profit when a cost category has incomplete evidence", () => {
    const coverage: ProfitCoverage[] = complete.map((item) =>
      item.category === "PRODUCT_COST"
        ? { ...item, status: "PARTIAL" }
        : item,
    );
    expect(
      calculateOperatingProfit(
        scope,
        [entry("RECOGNIZED_REVENUE", 10000n, "sale")],
        coverage,
      ),
    ).toMatchObject({
      status: "INSUFFICIENT_EVIDENCE",
      operatingProfitMinor: null,
      missingCategories: ["PRODUCT_COST"],
    });
  });

  it("distinguishes verified zero from unknown data", () => {
    expect(
      calculateOperatingProfit(scope, [], complete).operatingProfitMinor,
    ).toBe("0");
    expect(calculateOperatingProfit(scope, [], []).operatingProfitMinor).toBe(
      null,
    );
  });

  it("preserves operating losses and large integer precision", () => {
    expect(
      calculateOperatingProfit(
        scope,
        [entry("STAFF_ACCRUAL", 100n, "earning")],
        complete,
      ).operatingProfitMinor,
    ).toBe("-100");
    expect(
      calculateOperatingProfit(
        scope,
        [entry("RECOGNIZED_REVENUE", 9007199254740993n, "sale")],
        complete,
      ).operatingProfitMinor,
    ).toBe("9007199254740993");
  });

  it("rejects duplicate evidence even across different categories", () => {
    expect(() =>
      calculateOperatingProfit(
        scope,
        [
          entry("PRODUCT_COST", 100n, "same"),
          entry("OTHER_OPERATING_EXPENSE", 100n, "same"),
        ],
        complete,
      ),
    ).toThrow(RangeError);
  });

  it("rejects foreign scope, out-of-period and invalid amounts", () => {
    const base = entry("RECOGNIZED_REVENUE", 100n, "sale");
    const changes: Partial<ProfitEntry>[] = [
      { businessId: "b" },
      { currency: "USD" },
      { recognizedAt: scope.end },
      { amountMinor: -1n },
    ];
    for (const change of changes) {
      expect(() =>
        calculateOperatingProfit(scope, [{ ...base, ...change }], complete),
      ).toThrow(RangeError);
    }
  });

  it("rejects unsubstantiated complete coverage and duplicate attestations", () => {
    const first = complete[0]!;
    expect(() =>
      calculateOperatingProfit(scope, [], [{ ...first, evidenceId: "" }]),
    ).toThrow(RangeError);
    expect(() =>
      calculateOperatingProfit(scope, [], [...complete, first]),
    ).toThrow(RangeError);
    expect(() =>
      calculateOperatingProfit(scope, [], [{ ...first, end: scope.start }]),
    ).toThrow(RangeError);
  });
});
