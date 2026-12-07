import { describe, expect, it } from "vitest";
import { accumulateAiCost } from "./ai-cost-accumulator.js";

const rates = {
  inputPerMillionMinor: 500_000n,
  outputPerMillionMinor: 500_000n,
  toolExecutionMinor: 2n,
};
describe("AI cost accumulation", () => {
  it("carries fractional costs across events", () => {
    const first = accumulateAiCost(1n, 0n, 0n, rates, 0n);
    expect(first).toEqual({ amountMinor: 0n, remainder: 500_000n });
    expect(accumulateAiCost(0n, 1n, 0n, rates, first.remainder)).toEqual({
      amountMinor: 1n,
      remainder: 0n,
    });
  });
  it("preserves exact tool charges", () => {
    expect(accumulateAiCost(0n, 0n, 3n, rates, 1n)).toEqual({
      amountMinor: 6n,
      remainder: 1n,
    });
  });
  it("rejects invalid remainder", () => {
    expect(() => accumulateAiCost(0n, 0n, 0n, rates, 1_000_000n)).toThrow();
  });
});
