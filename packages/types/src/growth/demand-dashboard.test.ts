import { describe, it, expect, vi } from "vitest";
import { parseDemandDashboard, reviewDemandSignal } from "./business-growth.js";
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

it("reviews only a consented pending observation and validates its receipt", async () => {
  const pending = {
    ...signal,
    signalType: "UNFULFILLED_DEMAND",
    source: "OBSERVED",
    review: "PENDING",
  };
  const dashboard = parseDemandDashboard(
    { ...data, signals: [pending] },
    "b",
    window,
  );
  expect(dashboard.signals[0]?.review).toBe("PENDING");
  expect(() =>
    parseDemandDashboard(
      {
        ...data,
        signals: [{ ...signal, review: "PENDING" }],
      },
      "b",
      window,
    ),
  ).toThrow("Invalid demand observation");

  const request = vi.fn().mockResolvedValue({ id: "d", status: "REVIEWED" });
  await expect(
    reviewDemandSignal({ request }, dashboard, "foreign"),
  ).rejects.toThrow("Invalid demand review scope");
  expect(request).not.toHaveBeenCalled();
  await reviewDemandSignal({ request }, dashboard, "d");
  expect(request).toHaveBeenCalledWith(
    "/businesses/b/marketplace/demand/d/review",
    "POST",
  );
  request.mockResolvedValueOnce({ id: "foreign", status: "REVIEWED" });
  await expect(reviewDemandSignal({ request }, dashboard, "d")).rejects.toThrow(
    "Invalid demand review receipt",
  );
});
