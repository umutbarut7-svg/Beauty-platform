import { it, expect } from "vitest";
import { DateTime } from "luxon";
import { dayCapacity } from "./daily-capacity.js";
it("clips overlapping shifts and visits to opening hours minus leave and respects member identity", () => {
  const day = DateTime.fromISO("2026-12-15", { zone: "Europe/Istanbul" });
  const who = { staffId: "s", businessMemberId: null };
  const hour = { ...who, startTime: "08:00", endTime: "18:00" };
  const span = (a: number, b: number) => ({
    ...who,
    startsAt: day.plus({ hours: a }).toJSDate(),
    endsAt: day.plus({ hours: b }).toJSDate(),
  });
  expect(
    dayCapacity(
      day,
      [{ id: "s", userId: "u" }],
      [{ id: "m", userId: "u" }],
      [{ openTime: "09:00", closeTime: "17:00" }],
      [hour, hour],
      [{ ...span(12, 13), staffId: null, businessMemberId: "m" }],
      [span(8, 11), span(10, 14), { ...span(14, 17), staffId: "other" }],
    ),
  ).toEqual({ scheduled: 7 * 3600000, booked: 4 * 3600000 });
  expect(dayCapacity(day, [], [], [], [], [], [])).toEqual({
    scheduled: 0,
    booked: 0,
  });
});
