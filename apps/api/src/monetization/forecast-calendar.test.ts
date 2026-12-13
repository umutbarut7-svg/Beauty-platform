import { describe, expect, it } from "vitest";
import { forecastCalendar } from "./forecast-calendar.js";

describe("forecast calendar", () => {
  it("excludes the current Istanbul calendar day", () => {
    const calendar = forecastCalendar(
      "Europe/Istanbul",
      new Date("2026-12-08T01:00:00Z"),
    );
    expect(calendar.end.toISOString()).toBe("2026-12-07T21:00:00.000Z");
    expect(calendar.middle.toISOString()).toBe("2026-11-07T21:00:00.000Z");
    expect(calendar.start.toISOString()).toBe("2026-10-08T21:00:00.000Z");
  });

  it("counts local calendar days across spring daylight saving", () => {
    const calendar = forecastCalendar(
      "America/New_York",
      new Date("2026-04-01T15:00:00Z"),
    );
    expect(calendar.end.toISOString()).toBe("2026-04-01T04:00:00.000Z");
    expect(calendar.middle.toISOString()).toBe("2026-03-02T05:00:00.000Z");
    expect(calendar.end.getTime() - calendar.middle.getTime()).toBe(
      (30 * 24 - 1) * 3_600_000,
    );
    expect(calendar.historyDays).toBe(60);
  });

  it("supports the UTC timezone", () => {
    expect(
      forecastCalendar(
        "UTC",
        new Date("2026-12-08T12:00:00Z"),
      ).end.toISOString(),
    ).toBe("2026-12-08T00:00:00.000Z");
  });

  it("rejects invalid timezones and dates", () => {
    expect(() => forecastCalendar("Not/AZone", new Date())).toThrow(RangeError);
    expect(() => forecastCalendar("UTC", new Date(NaN))).toThrow(RangeError);
  });
});
