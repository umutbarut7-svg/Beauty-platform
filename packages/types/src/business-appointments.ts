import { readExpertConsultationFields } from "./appointment-consultation.js";
import { productSelection } from "./booking-basket.js";
import type { MvpApiClient } from "./mvp-client.js";
import {
  APPOINTMENT_STATUSES,
  canTransitionAppointment,
  type AppointmentStatus,
} from "./index.js";
import { object, resourceId, currencyCode } from "./finance/financial-cash.js";
import { validDay } from "./finance/daily-close.js";
type Api = Pick<MvpApiClient, "request">;
const path = (businessId: string) => {
  if (!resourceId(businessId)) throw new Error("Invalid appointment scope");
  return "/businesses/" + businessId + "/appointments";
};
const instant = (v: unknown): v is string =>
  typeof v === "string" &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const status = (v: unknown): v is AppointmentStatus =>
  APPOINTMENT_STATUSES.some((s) => s === v);
const name = (v: unknown) => {
  if (typeof v !== "string" || v.length > 500)
    throw new Error("Invalid appointment label");
  return v;
};
const nullableName = (v: unknown) => (v === null ? null : name(v));
export function parseDayAppointment(input: unknown, businessId: string) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    !resourceId(r.id) ||
    !status(r.status) ||
    !instant(r.startsAt) ||
    !instant(r.endsAt) ||
    !instant(r.updatedAt) ||
    Date.parse(r.endsAt) <= Date.parse(r.startsAt) ||
    typeof r.price !== "string" ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(r.price) ||
    !(r.businessCustomerId === null || resourceId(r.businessCustomerId))
  )
    throw new Error("Appointment scope or value mismatch");
  const customer =
    r.businessCustomer === null ? null : object(r.businessCustomer);
  if ((customer === null) !== (r.businessCustomerId === null))
    throw new Error("Invalid customer linkage");
  const expertId = r.staff === null ? undefined : object(r.staff).id;
  const locationId = r.location === null ? undefined : object(r.location).id;
  if (locationId !== undefined && !resourceId(locationId))
    throw new Error("Invalid appointment location");
  if (expertId !== undefined && !resourceId(expertId))
    throw new Error("Invalid appointment professional");
  return {
    ...productSelection(r.requestedProducts),
    ...readExpertConsultationFields(r.requestsExpertConsultation),
    ...(expertId !== undefined ? { expertId } : {}),
    ...(locationId !== undefined ? { locationId } : {}),
    id: r.id,
    businessId,
    businessCustomerId: r.businessCustomerId,
    status: r.status,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    updatedAt: r.updatedAt,
    price: r.price,
    currency: currencyCode(r.currency),
    serviceName: name(object(r.service).name),
    locationName: r.location === null ? null : name(object(r.location).name),
    staffName: r.staff === null ? null : name(object(r.staff).displayName),
    customerName: customer
      ? [nullableName(customer.firstName), nullableName(customer.lastName)]
          .filter(Boolean)
          .join(" ")
      : null,
  };
}
export type DayAppointment = ReturnType<typeof parseDayAppointment>;
export {
  expertColumns,
  appointmentTimeline,
  visitMinutes,
  shiftAgendaDay,
  agendaFilters,
  agendaCounts,
  filterAgenda,
  agendaStatus,
  agendaTimeScale,
  type AgendaFilter,
} from "./expert-columns.js";
export function parseAppointmentDay(
  input: unknown,
  businessId: string,
  day: string,
  timezone: string,
  after?: string,
) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    r.day !== day ||
    r.timezone !== timezone ||
    !validDay(day) ||
    !Array.isArray(r.items) ||
    r.items.length > 50 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Invalid appointment day");
  const local = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone,
  });
  const items = r.items.map((v) => parseDayAppointment(v, businessId));
  for (const item of items) {
    const parts = local.formatToParts(new Date(item.startsAt));
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    if (
      [part("year"), part("month"), part("day")].join("-") !== day ||
      item.id === after
    )
      throw new Error("Appointment day scope mismatch");
  }
  if (
    new Set(items.map((v) => v.id)).size !== items.length ||
    (r.nextCursor !== null &&
      (items.length !== 50 || items.at(-1)?.id !== r.nextCursor))
  )
    throw new Error("Invalid appointment cursor");
  return { items, nextCursor: r.nextCursor };
}
export async function readAppointmentDay(
  api: Api,
  businessId: string,
  day: string,
  timezone: string,
  after?: string,
) {
  if (!validDay(day) || (after !== undefined && !resourceId(after)))
    throw new Error("Invalid appointment day query");
  return parseAppointmentDay(
    await api.request<unknown>(
      path(businessId) + "/day?day=" + day + (after ? "&after=" + after : ""),
    ),
    businessId,
    day,
    timezone,
    after,
  );
}
export async function readAppointmentHistory(
  api: Api,
  businessId: string,
  appointmentId: string,
) {
  if (!resourceId(appointmentId)) throw new Error("Invalid appointment ID");
  const raw = await api.request<unknown>(
    path(businessId) + "/" + appointmentId + "/status-history",
  );
  if (!Array.isArray(raw)) throw new Error("Invalid appointment history");
  const rows = raw.map((v) => {
    const r = object(v);
    if (
      r.businessId !== businessId ||
      r.appointmentId !== appointmentId ||
      !resourceId(r.id) ||
      !status(r.toStatus) ||
      !(r.fromStatus === null || status(r.fromStatus)) ||
      !instant(r.changedAt) ||
      !(r.reason === null || typeof r.reason === "string")
    )
      throw new Error("Appointment history scope mismatch");
    return {
      id: r.id,
      fromStatus: r.fromStatus,
      toStatus: r.toStatus,
      changedAt: r.changedAt,
      reason: r.reason,
    };
  });
  if (new Set(rows.map((v) => v.id)).size !== rows.length)
    throw new Error("Duplicate appointment history");
  return rows;
}
export async function changeAppointmentStatus(
  api: Api,
  businessId: string,
  item: Pick<DayAppointment, "id" | "businessId" | "status" | "updatedAt">,
  target: AppointmentStatus,
  reason: string,
) {
  if (
    item.businessId !== businessId ||
    !resourceId(item.id) ||
    !status(item.status) ||
    !instant(item.updatedAt) ||
    !status(target) ||
    !canTransitionAppointment(item.status, target) ||
    reason !== reason.trim() ||
    reason.length > 500 ||
    ((target === "CANCELLED" || target === "NO_SHOW") && !reason)
  )
    throw new Error("Invalid appointment transition");
  const r = object(
    await api.request<unknown>(
      path(businessId) + "/" + item.id + "/status",
      "PATCH",
      {
        status: target,
        expectedStatus: item.status,
        expectedUpdatedAt: item.updatedAt,
        ...(reason ? { reason } : {}),
      },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.id !== item.id ||
    r.status !== target ||
    !instant(r.updatedAt)
  )
    throw new Error("Appointment status receipt mismatch");
  return { status: target, updatedAt: r.updatedAt };
}

export type RescheduleAppointment = Pick<
  DayAppointment,
  "id" | "businessId" | "status" | "startsAt" | "endsAt" | "updatedAt"
>;
export type RescheduleSlot = { startsAt: string; endsAt: string };
export async function readRescheduleSlots(
  api: Api,
  businessId: string,
  item: RescheduleAppointment,
  day: string,
  timezone: string,
) {
  if (
    item.businessId !== businessId ||
    !resourceId(item.id) ||
    !validDay(day) ||
    !["PENDING", "CONFIRMED"].includes(item.status)
  )
    throw new Error("Invalid reschedule scope");
  const r = object(
    await api.request<unknown>(
      path(businessId) + "/" + item.id + "/reschedule-slots?day=" + day,
    ),
  );
  if (
    r.businessId !== businessId ||
    r.appointmentId !== item.id ||
    r.day !== day ||
    r.timezone !== timezone ||
    r.expectedStatus !== item.status ||
    r.expectedUpdatedAt !== item.updatedAt ||
    !Array.isArray(r.slots) ||
    r.slots.length > 1440
  )
    throw new Error("Reschedule options stale or mismatched");
  const local = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone,
  });
  const slots = r.slots.map((v) => {
    const s = object(v);
    if (
      !instant(s.startsAt) ||
      !instant(s.endsAt) ||
      Date.parse(s.endsAt) - Date.parse(s.startsAt) !==
        Date.parse(item.endsAt) - Date.parse(item.startsAt) ||
      s.startsAt === item.startsAt
    )
      throw new Error("Invalid reschedule slot");
    const parts = local.formatToParts(new Date(s.startsAt));
    if (
      ["year", "month", "day"]
        .map((p) => parts.find((x) => x.type === p)?.value)
        .join("-") !== day
    )
      throw new Error("Reschedule day mismatch");
    return { startsAt: s.startsAt, endsAt: s.endsAt };
  });
  if (new Set(slots.map((s) => s.startsAt)).size !== slots.length)
    throw new Error("Duplicate reschedule slots");
  return slots;
}
export async function confirmReschedule(
  api: Api,
  businessId: string,
  item: RescheduleAppointment,
  slot: RescheduleSlot,
  customerAgreed: boolean,
) {
  if (
    item.businessId !== businessId ||
    !resourceId(item.id) ||
    !instant(item.updatedAt) ||
    !["PENDING", "CONFIRMED"].includes(item.status) ||
    !customerAgreed ||
    !instant(slot.startsAt) ||
    !instant(slot.endsAt) ||
    slot.startsAt === item.startsAt ||
    Date.parse(slot.startsAt) <= Date.now() ||
    Date.parse(slot.endsAt) - Date.parse(slot.startsAt) !==
      Date.parse(item.endsAt) - Date.parse(item.startsAt)
  )
    throw new Error("Invalid reschedule confirmation");
  const r = object(
    await api.request<unknown>(
      path(businessId) + "/" + item.id + "/reschedule/confirmed",
      "PATCH",
      {
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        expectedStatus: item.status,
        expectedUpdatedAt: item.updatedAt,
        customerAgreed: true,
      },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.id !== item.id ||
    r.status !== item.status ||
    r.startsAt !== slot.startsAt ||
    r.endsAt !== slot.endsAt ||
    !instant(r.updatedAt) ||
    Date.parse(r.updatedAt) <= Date.parse(item.updatedAt)
  )
    throw new Error("Reschedule receipt mismatch");
}

export type BookingOption = {
  staffId: string;
  staffName: string;
  serviceId: string;
  serviceName: string;
  locations: { id: string; name: string }[];
};
export type BookingSelection = {
  accountKind?: "LINKED" | "CRM_ONLY";
  businessCustomerId: string;
  staffMemberId: string;
  serviceId: string;
  locationId: string;
  date: string;
};
export type BookingQuote = BookingSelection & {
  businessId: string;
  timezone: string;
  price: string;
  currency: string;
  slots: RescheduleSlot[];
};
export type BookingCommand = {
  accountKind?: "LINKED" | "CRM_ONLY";
  businessId: string;
  requestId: string;
  businessCustomerId: string;
  staffMemberId: string;
  serviceId: string;
  locationId: string;
  startsAt: string;
  endsAt: string;
  price: string;
  currency: string;
  customerAgreed: true;
};
export async function readBookingCustomers(
  api: Api,
  businessId: string,
  search: string,
) {
  const q = search.trim();
  if (q.length < 2 || q.length > 100)
    throw new Error("Invalid customer search");
  return parseBookingCustomers(
    await api.request<unknown>(
      path(businessId) + "/manager-customers?search=" + encodeURIComponent(q),
    ),
    businessId,
  );
}
export type BookingCustomerEntry = {
  businessId: string;
  customerId: string;
  revision: number;
};
export async function readBookingCustomer(
  api: Api,
  businessId: string,
  customerId: string,
) {
  if (!resourceId(customerId)) throw new Error("Geçersiz müşteri seçimi.");
  const page = parseBookingCustomers(
    await api.request<unknown>(
      path(businessId) +
        "/manager-customers?customerId=" +
        encodeURIComponent(customerId),
    ),
    businessId,
  );
  if (
    page.limited ||
    page.items.length !== 1 ||
    page.items[0]?.id !== customerId
  )
    throw new Error(
      "Müşteri bu işletmenin izinli randevu kapsamına dahil değil.",
    );
  return page;
}
function parseBookingCustomers(input: unknown, businessId: string) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    typeof r.limited !== "boolean" ||
    !Array.isArray(r.items) ||
    r.items.length > 50
  )
    throw new Error("Customer selection mismatch");
  const items = r.items.map((v) => {
    const x = object(v);
    if (!resourceId(x.id)) throw new Error("Invalid customer ID");
    if (
      x.accountKind !== undefined &&
      x.accountKind !== "LINKED" &&
      x.accountKind !== "CRM_ONLY"
    )
      throw new Error("Invalid customer kind");
    const source =
      x.fullSalonSource === undefined || x.fullSalonSource === null
        ? null
        : object(x.fullSalonSource);
    if (
      source &&
      (!Number.isInteger(source.rowNumber) ||
        typeof source.rowNumber !== "number" ||
        source.rowNumber < 1 ||
        source.rowNumber > 1000)
    )
      throw new Error("Invalid source row");
    return {
      id: x.id,
      accountKind:
        x.accountKind === "CRM_ONLY"
          ? ("CRM_ONLY" as const)
          : ("LINKED" as const),
      label:
        [nullableName(x.firstName), nullableName(x.lastName)]
          .filter(Boolean)
          .join(" ") +
        " · " +
        (nullableName(x.phone) ||
          nullableName(x.email) ||
          nullableName(x.accountEmail) ||
          "—") +
        (source ? " · Full Salon " + source.rowNumber + ". satır" : ""),
    };
  });
  if (new Set(items.map((x) => x.id)).size !== items.length)
    throw new Error("Duplicate customer");
  return { items, limited: r.limited };
}
export async function readBookingOptions(
  api: Api,
  businessId: string,
): Promise<BookingOption[]> {
  const r = object(
    await api.request<unknown>(path(businessId) + "/manager-options"),
  );
  if (
    r.businessId !== businessId ||
    !Array.isArray(r.items) ||
    r.items.length > 200
  )
    throw new Error("Booking options mismatch");
  const items = r.items.map((v) => {
    const x = object(v);
    if (
      !resourceId(x.staffId) ||
      !resourceId(x.serviceId) ||
      !Array.isArray(x.locations) ||
      !x.locations.length ||
      x.locations.length > 50
    )
      throw new Error("Invalid booking option");
    const locations = x.locations.map((v) => {
      const l = object(v);
      if (!resourceId(l.id)) throw new Error("Invalid location");
      return { id: l.id, name: name(l.name) };
    });
    if (new Set(locations.map((l) => l.id)).size !== locations.length)
      throw new Error("Duplicate location");
    return {
      staffId: x.staffId,
      staffName: name(x.staffName),
      serviceId: x.serviceId,
      serviceName: name(x.serviceName),
      locations,
    };
  });
  if (
    new Set(items.map((x) => x.staffId + ":" + x.serviceId)).size !==
    items.length
  )
    throw new Error("Duplicate booking option");
  return items;
}
export async function readBookingQuote(
  api: Api,
  businessId: string,
  s: BookingSelection,
  timezone: string,
): Promise<BookingQuote> {
  if (
    ![s.businessCustomerId, s.staffMemberId, s.serviceId, s.locationId].every(
      resourceId,
    ) ||
    !validDay(s.date)
  )
    throw new Error("Invalid booking selection");
  const query = new URLSearchParams({
    businessCustomerId: s.businessCustomerId,
    staffMemberId: s.staffMemberId,
    serviceId: s.serviceId,
    locationId: s.locationId,
    date: s.date,
    ...(s.accountKind ? { accountKind: s.accountKind } : {}),
  });
  const r = object(
    await api.request<unknown>(path(businessId) + "/manager-slots?" + query),
  );
  if (
    r.businessId !== businessId ||
    r.timezone !== timezone ||
    Object.entries(s).some(([k, v]) => r[k] !== v) ||
    typeof r.price !== "string" ||
    !/^\d{1,10}(?:\.\d{1,2})?$/.test(r.price) ||
    !Array.isArray(r.slots) ||
    r.slots.length > 1440
  )
    throw new Error("Booking quote mismatch");
  const local = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone,
  });
  const slots = r.slots.map((v) => {
    const x = object(v);
    if (
      !instant(x.startsAt) ||
      !instant(x.endsAt) ||
      Date.parse(x.endsAt) <= Date.parse(x.startsAt)
    )
      throw new Error("Invalid booking slot");
    const parts = local.formatToParts(new Date(x.startsAt));
    if (
      ["year", "month", "day"]
        .map((p) => parts.find((x) => x.type === p)?.value)
        .join("-") !== s.date
    )
      throw new Error("Booking day mismatch");
    return { startsAt: x.startsAt, endsAt: x.endsAt };
  });
  if (new Set(slots.map((x) => x.startsAt)).size !== slots.length)
    throw new Error("Duplicate booking slots");
  return {
    ...s,
    businessId,
    timezone,
    price: r.price,
    currency: currencyCode(r.currency),
    slots,
  };
}
const bookingRequest = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    v,
  );
export function prepareBooking(
  quote: BookingQuote,
  slot: RescheduleSlot,
  requestId: string,
  agreed: boolean,
): BookingCommand {
  if (
    !agreed ||
    !bookingRequest(requestId) ||
    Date.parse(slot.startsAt) <= Date.now() ||
    !quote.slots.some(
      (s) => s.startsAt === slot.startsAt && s.endsAt === slot.endsAt,
    )
  )
    throw new Error("Invalid booking confirmation");
  const {
    businessId,
    businessCustomerId,
    staffMemberId,
    serviceId,
    locationId,
    price,
    currency,
    accountKind,
  } = quote;
  return {
    businessId,
    businessCustomerId,
    staffMemberId,
    serviceId,
    locationId,
    price,
    currency,
    ...(accountKind ? { accountKind } : {}),
    requestId,
    ...slot,
    customerAgreed: true,
  };
}
export async function postBooking(
  api: Api,
  businessId: string,
  command: BookingCommand,
) {
  if (
    command.businessId !== businessId ||
    !bookingRequest(command.requestId) ||
    !command.customerAgreed
  )
    throw new Error("Booking scope mismatch");
  const { businessId: scope, ...data } = command;
  const r = object(
    await api.request<unknown>(
      path(scope) + "/manager-confirmed",
      "POST",
      data,
    ),
  );
  if (
    r.businessId !== scope ||
    r.businessCustomerId !== command.businessCustomerId ||
    r.requestId !== command.requestId ||
    !resourceId(r.id)
  )
    throw new Error("Booking receipt mismatch");
  return { id: r.id };
}
