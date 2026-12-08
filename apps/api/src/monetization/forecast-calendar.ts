import { DateTime, IANAZone } from "luxon";

export function forecastCalendar(timezone: string, asOf: Date) {
  if (
    !IANAZone.isValidZone(timezone) ||
    !Number.isFinite(asOf.getTime())
  )
    throw new RangeError("Invalid forecast calendar");

  const today = DateTime.fromJSDate(asOf, { zone: timezone }).startOf("day");
  const middle = today.minus({ days: 30 }).startOf("day");
  const start = today.minus({ days: 60 }).startOf("day");
  if (!today.isValid || !middle.isValid || !start.isValid)
    throw new RangeError("Invalid forecast calendar");

  return {
    timezone,
    historyDays: 60,
    start: start.toJSDate(),
    middle: middle.toJSDate(),
    end: today.toJSDate(),
  };
}
