import { describe, expect, it, vi } from "vitest";
import { parseForecast, readForecast } from "./financial-forecast";
const row = {
  currency: "TRY",
  status: "AVAILABLE",
  observedWindows: 2,
  grossRevenueMinor: "9007199254740993",
  refundsMinor: "0",
  feesMinor: "0",
  netRevenueMinor: "9007199254740993",
};
const base = {
  businessId: "a",
  horizonDays: 30,
  method: "HISTORICAL_DAILY_AVERAGE_LOCAL",
  coverage: "NOT_VERIFIED",
  historyDays: 60,
  historyStart: "2026-10-10T00:00:00Z",
  historyEndExclusive: "2026-12-09T00:00:00Z",
  fullHistoryPossible: true,
  status: "AVAILABLE",
  forecasts: [row],
};
describe("ledger forecast presentation", () => {
  it("preserves exact large amounts and separates currencies", () => {
    const result = parseForecast(
      { ...base, forecasts: [row, { ...row, currency: "EUR" }] },
      "a",
      30,
    );
    expect(result.forecasts).toMatchObject([
      { currency: "TRY", grossRevenueMinor: row.grossRevenueMinor },
      { currency: "EUR" },
    ]);
  });
  it("rejects foreign business, wrong horizon, duplicate currency and incomplete evidence", () => {
    expect(() => parseForecast(base, "b", 30)).toThrow();
    expect(() => parseForecast(base, "a", 90)).toThrow();
    expect(() =>
      parseForecast({ ...base, forecasts: [row, row] }, "a", 30),
    ).toThrow();
    expect(() =>
      parseForecast({ ...base, fullHistoryPossible: false }, "a", 30),
    ).toThrow();
  });
  it("keeps missing history as insufficient rather than zero revenue", () => {
    const value = parseForecast(
      {
        ...base,
        status: "INSUFFICIENT_DATA",
        fullHistoryPossible: false,
        forecasts: [],
      },
      "a",
      30,
    );
    expect(value.forecasts).toEqual([]);
  });
  it("uses the read-only scoped ledger endpoint", async () => {
    const request = vi.fn().mockResolvedValue(base);
    await readForecast({ request }, "a", 30);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/ledger-forecast?horizonDays=30",
    );
    await expect(readForecast({ request }, "../b", 30)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
