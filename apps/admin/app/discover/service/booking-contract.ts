import {
  parsePublishedShareService,
  readExpertConsultationFields,
  type OrzellShareTarget,
  type PublishedShareService,
} from "@beauty-platform/types";

export interface SharedBookingReceipt {
  requestsExpertConsultation?: true;
  id: string;
  businessId: string;
  serviceId: string;
  professionalId: string;
  locationId: string;
  startsAt: string;
  endsAt: string;
  price: string;
  currency: string;
  status: string;
}
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
const instant = (value: unknown): value is string =>
  typeof value === "string" &&
  /(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  Number.isFinite(Date.parse(value));
const calendar = (timeZone: string) =>
  new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
function localDay(value: Date, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(value);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function initialSharedBookingSelection(
  target: OrzellShareTarget,
  published: PublishedShareService,
  now = new Date(),
) {
  return {
    locationId:
      published.locations.length === 1 ? published.locations[0]!.id : "",
    professionalId:
      target.professionalId ??
      (published.professionals.length === 1
        ? published.professionals[0]!.id
        : ""),
    date: localDay(now, calendar(published.business.timezone)),
  };
}
export function parseSharedQuote(
  value: unknown,
  target: OrzellShareTarget & {
    professionalId: string;
    locationId: string;
    date: string;
  },
) {
  if (
    !value ||
    typeof value !== "object" ||
    !("published" in value) ||
    !("slots" in value) ||
    !("locationId" in value) ||
    value.locationId !== target.locationId ||
    !("date" in value) ||
    value.date !== target.date
  )
    return null;
  const published = parsePublishedShareService(value.published, target);
  if (
    !published ||
    !published.locations.some(({ id }) => id === target.locationId) ||
    !Array.isArray(value.slots) ||
    value.slots.length > 1500
  )
    return null;
  const seen = new Set<number>();
  const slots: Array<{ startsAt: string; endsAt: string; staffId: string }> =
    [];
  const staff = published.professionals[0]!;
  const formatter = calendar(published.business.timezone);
  for (const slot of value.slots) {
    if (
      !slot ||
      typeof slot !== "object" ||
      slot.staffId !== target.professionalId ||
      !instant(slot.startsAt) ||
      !instant(slot.endsAt) ||
      Date.parse(slot.endsAt) <= Date.parse(slot.startsAt) ||
      Date.parse(slot.endsAt) - Date.parse(slot.startsAt) !==
        staff.durationMinutes * 60_000 ||
      localDay(new Date(slot.startsAt), formatter) !== target.date ||
      seen.has(Date.parse(slot.startsAt))
    )
      return null;
    seen.add(Date.parse(slot.startsAt));
    slots.push({
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      staffId: slot.staffId,
    });
  }
  return { published, slots };
}
export function sameSharedPrice(left: string, right: string) {
  const minor = (value: string) => {
    if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return null;
    const [whole = "0", fraction = ""] = value.split(".");
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  };
  const a = minor(left),
    b = minor(right);
  return a !== null && b !== null && a === b;
}
export function parseSharedReceipt(
  value: unknown,
  target: OrzellShareTarget,
): SharedBookingReceipt | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<SharedBookingReceipt>;
  if (
    !id(row.id) ||
    row.businessId !== target.businessId ||
    row.serviceId !== target.serviceId ||
    !id(row.professionalId) ||
    (target.professionalId && row.professionalId !== target.professionalId) ||
    !id(row.locationId) ||
    !instant(row.startsAt) ||
    !instant(row.endsAt) ||
    Date.parse(row.endsAt) <= Date.parse(row.startsAt) ||
    typeof row.price !== "string" ||
    !/^\d{1,10}(?:\.\d{1,2})?$/.test(row.price) ||
    typeof row.currency !== "string" ||
    !/^[A-Z]{3}$/.test(row.currency) ||
    ![
      "PENDING",
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
      "NO_SHOW",
    ].includes(row.status ?? "")
  )
    return null;
  try {
    return {
      id: row.id,
      businessId: row.businessId,
      serviceId: row.serviceId,
      professionalId: row.professionalId,
      locationId: row.locationId,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      price: row.price,
      currency: row.currency,
      status: row.status!,
      ...readExpertConsultationFields(row.requestsExpertConsultation),
    };
  } catch {
    return null;
  }
}
