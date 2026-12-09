import { describe, it, expect, vi } from "vitest";
import {
  localTime,
  validateHours,
  parseSchedule,
  writeHours,
  type Hour,
} from "./business-schedule.js";
const hour: Hour = {
  dayOfWeek: "MONDAY",
  startTime: "09:00",
  endTime: "18:00",
  isActive: true,
};
const raw = {
  businessId: "b",
  staffId: "s",
  timezone: "Europe/Istanbul",
  revision: "a".repeat(64),
  legacyHours: false,
  hours: [{ id: "h", ...hour, legacy: false }],
  timeOff: [],
};
describe("staff schedule", () => {
  it("converts in business zone and rejects ambiguous or missing DST time", () => {
    expect(localTime("2099-01-05T09:00", "Europe/Istanbul")).toBe(
      "2099-01-05T06:00:00.000Z",
    );
    expect(() => localTime("2026-03-29T02:30", "Europe/Berlin")).toThrow();
    expect(() => localTime("2026-10-25T02:30", "Europe/Berlin")).toThrow();
  });
  it("rejects overlapping intervals", () => {
    expect(() =>
      validateHours([hour, { ...hour, startTime: "17:00", endTime: "19:00" }]),
    ).toThrow();
  });
  it("checks revision and confirmed receipt", async () => {
    const snapshot = parseSchedule(raw, "b", "s", "Europe/Istanbul");
    const request = vi
      .fn()
      .mockResolvedValueOnce(raw)
      .mockResolvedValueOnce({ ...raw, hours: [] });
    await expect(
      writeHours({ request }, "b", snapshot, [hour]),
    ).resolves.toMatchObject({ staffId: "s" });
    expect(request).toHaveBeenCalledWith(
      "/businesses/b/staff/s/schedule/confirmed/hours",
      "PUT",
      { hours: [hour], expectedRevision: raw.revision },
    );
    await expect(
      writeHours({ request }, "b", snapshot, [hour]),
    ).rejects.toThrow("receipt");
    expect(() =>
      parseSchedule(raw, "foreign", "s", "Europe/Istanbul"),
    ).toThrow();
  });
});
