import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";
type Api = Pick<MvpApiClient, "request">;
export const days = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;
export const offTypes = ["BREAK", "TIME_OFF", "BLOCKED", "OTHER"] as const;
export type Hour = {
  dayOfWeek: (typeof days)[number];
  startTime: string;
  endTime: string;
  isActive: boolean;
};
export type TimeOffDraft = {
  startsAt: string;
  endsAt: string;
  type: (typeof offTypes)[number];
  reason: string;
};
const base = (b: string, s: string) => {
  if (!resourceId(b) || !resourceId(s))
    throw new Error("Invalid schedule scope");
  return "/businesses/" + b + "/staff/" + s + "/schedule/confirmed";
};
const clock = (v: unknown): v is string =>
  typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const instant = (v: unknown): v is string =>
  typeof v === "string" &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const day = (v: unknown): v is Hour["dayOfWeek"] => days.some((d) => d === v);
const offType = (v: unknown): v is TimeOffDraft["type"] =>
  offTypes.some((d) => d === v);
const revision = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
export function validateHours(hours: Hour[]) {
  if (
    hours.length > 35 ||
    hours.some(
      (h) =>
        !day(h.dayOfWeek) ||
        !clock(h.startTime) ||
        !clock(h.endTime) ||
        h.startTime >= h.endTime ||
        typeof h.isActive !== "boolean" ||
        hours.some(
          (o) =>
            o !== h &&
            o.dayOfWeek === h.dayOfWeek &&
            o.startTime < h.endTime &&
            o.endTime > h.startTime,
        ),
    )
  )
    throw new Error("Invalid or overlapping working hours");
  return hours;
}
export function localTime(value: string, timezone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    throw new Error("Invalid local time");
  const naive = Date.parse(value + ":00Z");
  if (
    !Number.isFinite(naive) ||
    new Date(naive).toISOString().slice(0, 16) !== value
  )
    throw new Error("Invalid date");
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const formatted = (n: number) => {
    const parts = fmt.formatToParts(new Date(n));
    const p = (k: string) => parts.find((x) => x.type === k)?.value;
    return (
      p("year") +
      "-" +
      p("month") +
      "-" +
      p("day") +
      "T" +
      p("hour") +
      ":" +
      p("minute")
    );
  };
  const offsets = new Set(
    [-86400000, 0, 86400000].map(
      (d) => Date.parse(formatted(naive + d) + ":00Z") - (naive + d),
    ),
  );
  const matches = [...offsets]
    .map((o) => naive - o)
    .filter((n) => formatted(n) === value);
  if (matches.length !== 1)
    throw new Error("Local time is ambiguous or unavailable");
  return new Date(matches[0]!).toISOString();
}
export function displayLocal(value: string, timezone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(new Date(value));
  const p = (k: string) => parts.find((x) => x.type === k)?.value;
  return (
    p("year") +
    "-" +
    p("month") +
    "-" +
    p("day") +
    "T" +
    p("hour") +
    ":" +
    p("minute")
  );
}
export function parseSchedule(
  raw: unknown,
  businessId: string,
  staffId: string,
  timezone: string,
) {
  const r = object(raw);
  if (
    r.businessId !== businessId ||
    r.staffId !== staffId ||
    r.timezone !== timezone ||
    !revision(r.revision) ||
    typeof r.legacyHours !== "boolean" ||
    !Array.isArray(r.hours) ||
    r.hours.length > 70 ||
    !Array.isArray(r.timeOff) ||
    r.timeOff.length > 200
  )
    throw new Error("Schedule scope mismatch");
  const hours = r.hours.map((v) => {
    const h = object(v);
    if (
      !resourceId(h.id) ||
      !day(h.dayOfWeek) ||
      !clock(h.startTime) ||
      !clock(h.endTime) ||
      h.startTime >= h.endTime ||
      typeof h.isActive !== "boolean" ||
      typeof h.legacy !== "boolean"
    )
      throw new Error("Invalid working hour");
    return {
      id: h.id,
      dayOfWeek: h.dayOfWeek,
      startTime: h.startTime,
      endTime: h.endTime,
      isActive: h.isActive,
      legacy: h.legacy,
    };
  });
  const timeOff = r.timeOff.map((v) => {
    const o = object(v);
    if (
      !resourceId(o.id) ||
      !instant(o.startsAt) ||
      !instant(o.endsAt) ||
      Date.parse(o.endsAt) <= Date.parse(o.startsAt) ||
      !offType(o.type) ||
      typeof o.legacy !== "boolean" ||
      !(o.reason === null || typeof o.reason === "string")
    )
      throw new Error("Invalid time off");
    return {
      id: o.id,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      type: o.type,
      reason: o.reason,
      legacy: o.legacy,
    };
  });
  if (
    new Set(hours.map((h) => h.id)).size !== hours.length ||
    new Set(timeOff.map((o) => o.id)).size !== timeOff.length ||
    r.legacyHours !== hours.some((h) => h.legacy)
  )
    throw new Error("Duplicate or inconsistent schedule");
  return {
    businessId,
    staffId,
    timezone,
    revision: r.revision,
    legacyHours: r.legacyHours,
    hours,
    timeOff,
  };
}
export type Schedule = ReturnType<typeof parseSchedule>;
export async function listScheduleStaff(api: Api, businessId: string) {
  if (!resourceId(businessId)) throw new Error("Invalid business");
  const r = object(
    await api.request<unknown>(
      "/businesses/" + businessId + "/staff-schedule/options",
    ),
  );
  if (
    r.businessId !== businessId ||
    !Array.isArray(r.items) ||
    r.items.length > 200
  )
    throw new Error("Staff scope mismatch");
  const items = r.items.map((v) => {
    const x = object(v);
    if (
      !resourceId(x.id) ||
      typeof x.displayName !== "string" ||
      x.displayName.length > 500
    )
      throw new Error("Invalid staff");
    return { id: x.id, name: x.displayName };
  });
  if (new Set(items.map((x) => x.id)).size !== items.length)
    throw new Error("Duplicate staff");
  return items;
}
export async function readSchedule(api: Api, b: string, s: string, z: string) {
  return parseSchedule(await api.request<unknown>(base(b, s)), b, s, z);
}
export async function writeHours(
  api: Api,
  b: string,
  snapshot: Schedule,
  hours: Hour[],
) {
  if (snapshot.businessId !== b || snapshot.legacyHours)
    throw new Error("Schedule scope or legacy mismatch");
  const body = validateHours(hours).map(
    ({ dayOfWeek, startTime, endTime, isActive }) => ({
      dayOfWeek,
      startTime,
      endTime,
      isActive,
    }),
  );
  const next = parseSchedule(
    await api.request<unknown>(base(b, snapshot.staffId) + "/hours", "PUT", {
      hours: body,
      expectedRevision: snapshot.revision,
    }),
    b,
    snapshot.staffId,
    snapshot.timezone,
  );
  const key = (h: Hour) =>
    [h.dayOfWeek, h.startTime, h.endTime, h.isActive].join(":");
  if (
    next.legacyHours ||
    next.hours.map(key).sort().join("|") !== body.map(key).sort().join("|")
  )
    throw new Error("Working hours receipt mismatch");
  return next;
}
export async function writeTimeOff(
  api: Api,
  b: string,
  snapshot: Schedule,
  draft: TimeOffDraft,
  id?: string,
) {
  if (
    snapshot.businessId !== b ||
    (id && !snapshot.timeOff.some((o) => o.id === id && !o.legacy))
  )
    throw new Error("Time off scope mismatch");
  const startsAt = localTime(draft.startsAt, snapshot.timezone),
    endsAt = localTime(draft.endsAt, snapshot.timezone),
    reason = draft.reason.trim();
  if (
    Date.parse(startsAt) <= Date.now() ||
    Date.parse(endsAt) <= Date.parse(startsAt) ||
    !offType(draft.type) ||
    reason.length > 500
  )
    throw new Error("Invalid time off");
  const next = parseSchedule(
    await api.request<unknown>(
      base(b, snapshot.staffId) + "/time-off" + (id ? "/" + id : ""),
      id ? "PATCH" : "POST",
      {
        startsAt,
        endsAt,
        type: draft.type,
        reason,
        expectedRevision: snapshot.revision,
      },
    ),
    b,
    snapshot.staffId,
    snapshot.timezone,
  );
  if (
    !next.timeOff.some(
      (o) =>
        (!id || o.id === id) &&
        !o.legacy &&
        o.startsAt === startsAt &&
        o.endsAt === endsAt &&
        o.type === draft.type &&
        (o.reason ?? "") === reason,
    )
  )
    throw new Error("Time off receipt mismatch");
  return next;
}
export async function removeTimeOff(
  api: Api,
  b: string,
  snapshot: Schedule,
  id: string,
) {
  if (
    snapshot.businessId !== b ||
    !resourceId(id) ||
    !snapshot.timeOff.some((o) => o.id === id && !o.legacy)
  )
    throw new Error("Time off scope mismatch");
  const next = parseSchedule(
    await api.request<unknown>(
      base(b, snapshot.staffId) + "/time-off/" + id + "/remove",
      "POST",
      { expectedRevision: snapshot.revision },
    ),
    b,
    snapshot.staffId,
    snapshot.timezone,
  );
  if (next.timeOff.some((o) => o.id === id))
    throw new Error("Time off removal receipt mismatch");
  return next;
}
