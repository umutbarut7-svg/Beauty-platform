import { describe, expect, it } from "vitest";
import { evaluateAICostBudget } from "./ai-cost-budget.js";

const snapshot = {
  currency: "TRY",
  limitMicroMinor: 100n,
  settledMicroMinor: 25n,
  reservedMicroMinor: 50n,
};

describe("exact AI cost budget", () => {
  it("allows an estimate reaching the exact remaining limit", () => {
    expect(
      evaluateAICostBudget(snapshot, {
        currency: "TRY",
        estimatedMicroMinor: 25n,
      }),
    ).toEqual({
      currency: "TRY",
      allowed: true,
      remainingMicroMinor: 25n,
      projectedMicroMinor: 100n,
      overLimitMicroMinor: 0n,
    });
  });

  it("denies one micro-minor above the remaining budget", () => {
    expect(
      evaluateAICostBudget(snapshot, {
        currency: "TRY",
        estimatedMicroMinor: 26n,
      }),
    ).toMatchObject({ allowed: false, overLimitMicroMinor: 1n });
  });

  it.each([0n, 75n])("denies disabled or exhausted budget %s", (limit) => {
    expect(
      evaluateAICostBudget(
        { ...snapshot, limitMicroMinor: limit },
        { currency: "TRY", estimatedMicroMinor: 0n },
      ).allowed,
    ).toBe(false);
  });

  it("preserves precision above the safe JavaScript integer range", () => {
    const limit = 9_007_199_254_740_993n;
    expect(
      evaluateAICostBudget(
        {
          ...snapshot,
          limitMicroMinor: limit,
          settledMicroMinor: limit - 2n,
          reservedMicroMinor: 1n,
        },
        { currency: "TRY", estimatedMicroMinor: 1n },
      ),
    ).toMatchObject({
      allowed: true,
      remainingMicroMinor: 1n,
      projectedMicroMinor: limit,
    });
  });

  it("rejects mixed currency and negative usage", () => {
    expect(() =>
      evaluateAICostBudget(snapshot, {
        currency: "USD",
        estimatedMicroMinor: 1n,
      }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateAICostBudget(snapshot, {
        currency: "TRY",
        estimatedMicroMinor: -1n,
      }),
    ).toThrow(RangeError);
  });
});
