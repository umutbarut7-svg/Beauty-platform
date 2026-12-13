import { describe, it, expect } from "vitest";
import { parseDemandDashboard } from "./business-growth.js";
const window = "ROLLING_30_DAYS" as const;
const signal = {
  id: "d",
  signalType: "PREDICTED_DEMAND",
  source: "PREDICTED",
  timeWindow: window,
  value: "1.25",
  observedAt: "2026-12-09T10:00:00Z",
  dataState: "AVAILABLE",
};
const data = {
  businessId: "b",
  window,
  status: "NO_DATA",
  snapshot: null,
  signals: [signal],
};
describe("scoped demand dashboard", () => {
  it("keeps predicted signal distinct from observed demand", () => {
    expect(parseDemandDashboard(data, "b", window).signals[0]).toMatchObject({
      source: "PREDICTED",
      value: "1.25",
    });
  });
  it("rejects foreign scope, duplicate observations and malformed values", () => {
    expect(() => parseDemandDashboard(data, "foreign", window)).toThrow();
    expect(() => parseDemandDashboard(data, "b", "ROLLING_7_DAYS")).toThrow();
    expect(() =>
      parseDemandDashboard({ ...data, signals: [signal, signal] }, "b", window),
    ).toThrow();
    expect(() =>
      parseDemandDashboard(
        { ...data, signals: [{ ...signal, value: "NaN" }] },
        "b",
        window,
      ),
    ).toThrow();
  });
});
