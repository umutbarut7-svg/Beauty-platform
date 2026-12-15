import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";
import {
  readHistoricalService,
  type HistoricalService,
} from "./published-share-service.js";
import { parsePassportPage } from "./passport-page.js";
import { APPOINTMENT_STATUSES, type AppointmentStatus } from "./index.js";
type Api = Pick<MvpApiClient, "request">;
const label = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= 500;
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const revision = (v: unknown): v is string =>
  date(v) && new Date(v).toISOString() === v;
const status = (v: unknown): v is AppointmentStatus =>
  APPOINTMENT_STATUSES.some((s) => s === v);
export type OwnBooking = HistoricalService & {
  id: string;
  businessId: string;
  status: AppointmentStatus;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  price: string;
  currency: string;
  businessName: string;
  timezone: string;
  serviceName: string;
  locationName: string | null;
};
export function parseOwnBookings(raw: unknown, actorId: string) {
  const r = object(raw);
  if (
    !resourceId(actorId) ||
    r.actorId !== actorId ||
    !Array.isArray(r.items) ||
    r.items.length > 50 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Booking scope mismatch");
  const seen = new Set<string>();
  const items: OwnBooking[] = r.items.map((v) => {
    const x = object(v),
      b = object(x.business),
      s = object(x.service),
      l = x.location === null ? null : object(x.location);
    if (
      !resourceId(x.id) ||
      seen.has(x.id) ||
      !resourceId(x.businessId) ||
      !status(x.status) ||
      !date(x.startsAt) ||
      !date(x.endsAt) ||
      Date.parse(x.endsAt) <= Date.parse(x.startsAt) ||
      !revision(x.updatedAt) ||
      typeof x.price !== "string" ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(x.price) ||
      typeof x.currency !== "string" ||
      !/^[A-Z]{3}$/.test(x.currency) ||
      !label(b.name) ||
      !label(b.timezone) ||
      !label(s.name) ||
      (l && !label(l.name))
    )
      throw new Error("Invalid booking");
    new Intl.DateTimeFormat("tr-TR", { timeZone: b.timezone });
    seen.add(x.id);
    return {
      ...(x.status === "COMPLETED" ? readHistoricalService(x) : {}),
      id: x.id,
      businessId: x.businessId,
      status: x.status,
      startsAt: x.startsAt,
      endsAt: x.endsAt,
      updatedAt: x.updatedAt,
      price: x.price,
      currency: x.currency,
      businessName: b.name,
      timezone: b.timezone,
      serviceName: s.name,
      locationName: l ? (l.name as string) : null,
    };
  });
  if (
    r.nextCursor !== null &&
    (items.length !== 50 || items.at(-1)?.id !== r.nextCursor)
  )
    throw new Error("Invalid booking cursor");
  return { items, nextCursor: r.nextCursor };
}
export async function readOwnBookings(
  api: Api,
  actorId: string,
  after?: string,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Invalid cursor");
  return parseOwnBookings(
    await api.request<unknown>(
      "/mvp/v1/customer/bookings" +
        (after ? "?after=" + encodeURIComponent(after) : ""),
    ),
    actorId,
  );
}
const path = (b: OwnBooking) => {
  if (!resourceId(b.businessId) || !resourceId(b.id))
    throw new Error("Invalid booking scope");
  return (
    "/mvp/v1/customer/businesses/" + b.businessId + "/appointments/" + b.id
  );
};
export async function cancelOwnBooking(
  api: Api,
  actorId: string,
  b: OwnBooking,
) {
  if (
    !resourceId(actorId) ||
    !["PENDING", "CONFIRMED"].includes(b.status) ||
    Date.parse(b.startsAt) <= Date.now() ||
    !revision(b.updatedAt)
  )
    throw new Error("Invalid cancellation");
  const r = object(
    await api.request<unknown>(path(b) + "/cancel", "POST", {
      expectedStatus: b.status,
      expectedUpdatedAt: b.updatedAt,
    }),
  );
  if (
    r.actorId !== actorId ||
    r.businessId !== b.businessId ||
    r.appointmentId !== b.id ||
    r.status !== "CANCELLED"
  )
    throw new Error("Cancellation receipt mismatch");
}
export async function readOwnResult(api: Api, actorId: string, b: OwnBooking) {
  const r = object(await api.request<unknown>(path(b) + "/result"));
  if (
    !resourceId(actorId) ||
    r.actorId !== actorId ||
    r.businessId !== b.businessId ||
    r.appointmentId !== b.id
  )
    throw new Error("Result scope mismatch");
  if (r.result === null) return null;
  const result = parsePassportPage({ items: [r.result], nextCursor: null })
    .items[0]!;
  if (
    b.status !== "COMPLETED" ||
    result.businessId !== b.businessId ||
    result.appointmentId !== b.id
  )
    throw new Error("Result scope mismatch");
  return result;
}
export async function recordOwnSatisfaction(
  api: Api,
  actorId: string,
  b: OwnBooking,
  outcome: "SATISFIED" | "UNSATISFIED" | "UNSURE",
  key: string,
) {
  if (
    !["SATISFIED", "UNSATISFIED", "UNSURE"].includes(outcome) ||
    !resourceId(key)
  )
    throw new Error("Invalid satisfaction");
  const current = await readOwnResult(api, actorId, b);
  if (!current || current.satisfaction)
    throw new Error("Result not available for feedback");
  const r = object(
    await api.request<unknown>(
      "/mvp/v1/businesses/" +
        b.businessId +
        "/appointments/" +
        b.id +
        "/satisfaction",
      "POST",
      { outcome, idempotencyKey: key },
    ),
  );
  if (r.outcome !== outcome || !date(r.createdAt))
    throw new Error("Feedback receipt mismatch");
  const verified = await readOwnResult(api, actorId, b);
  if (verified?.satisfaction?.outcome !== outcome)
    throw new Error("Feedback not verified");
  return verified;
}
