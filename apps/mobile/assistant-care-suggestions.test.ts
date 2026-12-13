import { describe, expect, it } from "vitest";
import { careSuggestions } from "./assistant-care-suggestions";

const now = Date.parse("2026-12-07T12:00:00Z");
const base = {
  status: "ACTIVE",
  validFrom: "2026-12-06T00:00:00Z",
  expiresAt: "2026-12-08T00:00:00Z",
  predictionType: "NEXT_LIKELY_SERVICE",
  predictedValue: { serviceId: "service-1" },
};

describe("care suggestion projection", () => {
  it("projects only the service reference and expiry", () => {
    expect(careSuggestions({ ...base, privateNote: "private" }, now)).toEqual([
      { kind: "service", serviceId: "service-1", expiresAt: base.expiresAt },
    ]);
  });
  it("rejects expired suggestions at the boundary", () => {
    expect(careSuggestions(base, Date.parse(base.expiresAt))).toEqual([]);
  });
  it("rejects malformed prediction types without coercion", () => {
    expect(
      careSuggestions({ ...base, predictionType: { toString: null } }, now),
    ).toEqual([]);
  });
  it("rejects maintenance starting at expiry", () => {
    expect(
      careSuggestions(
        {
          ...base,
          predictionType: "MAINTENANCE_REFRESH_NEED",
          predictedValue: {
            windowStart: base.expiresAt,
            windowEnd: "2026-12-09T00:00:00Z",
          },
        },
        now,
      ),
    ).toEqual([]);
  });
  it("deduplicates repeated service suggestions", () => {
    expect(careSuggestions([base, base], now)).toHaveLength(1);
  });
});
