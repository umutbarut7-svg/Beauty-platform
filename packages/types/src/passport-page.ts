import type { MvpResult } from "./mvp-client.js";
import {
  readHistoricalService,
  type HistoricalService,
} from "./published-share-service.js";
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
export type PassportEntry = MvpResult & {
  appointment?: HistoricalService & {
    products?: string[];
    startsAt: string;
    timezone?: string;
    completedAt: string | null;
    service: { name: string };
    business: { name: string };
  };
};
type Page = { items: PassportEntry[]; nextCursor: string | null };
const date = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
function context(input: unknown): NonNullable<PassportEntry["appointment"]> {
  const row = record(input);
  const service = record(row.service);
  const business = record(row.business);
  if (
    !date(row.startsAt) ||
    !(row.completedAt === null || date(row.completedAt)) ||
    (row.timezone !== undefined &&
      (typeof row.timezone !== "string" ||
        !row.timezone ||
        row.timezone.length > 100)) ||
    typeof service.name !== "string" ||
    typeof business.name !== "string"
  )
    throw new Error("Invalid passport appointment");
  const products = row.products;
  if (
    products !== undefined &&
    (!Array.isArray(products) ||
      products.length > 50 ||
      products.some(
        (name) => typeof name !== "string" || !name.trim() || name.length > 200,
      ))
  )
    throw new Error("Invalid passport products");
  return {
    ...(products?.length ? { products: products as string[] } : {}),
    ...readHistoricalService(row),
    startsAt: row.startsAt,
    completedAt: row.completedAt,
    ...(row.timezone ? { timezone: row.timezone } : {}),
    service: { name: service.name },
    business: { name: business.name },
  };
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid passport page");
  return value as Record<string, unknown>;
}
export function parsePassportPage(input: unknown): Page {
  const value = record(input);
  if (
    !Array.isArray(value.items) ||
    value.items.length > 50 ||
    !(value.nextCursor === null || id(value.nextCursor))
  )
    throw new Error("Invalid passport page");
  const seen = new Set<string>();
  const items = value.items.map((input: unknown): PassportEntry => {
    const row = record(input);
    if (
      !id(row.id) ||
      seen.has(row.id) ||
      !id(row.businessId) ||
      !id(row.appointmentId) ||
      typeof row.summary !== "string" ||
      row.summary.length > 10000 ||
      typeof row.createdAt !== "string" ||
      !Number.isFinite(Date.parse(row.createdAt))
    )
      throw new Error("Invalid passport page");
    seen.add(row.id);
    const satisfaction =
      row.satisfaction === null ? null : record(row.satisfaction);
    if (
      satisfaction &&
      (typeof satisfaction.outcome !== "string" ||
        !["SATISFIED", "UNSATISFIED", "UNSURE"].includes(satisfaction.outcome))
    )
      throw new Error("Invalid passport page");
    return {
      id: row.id,
      businessId: row.businessId,
      appointmentId: row.appointmentId,
      summary: row.summary,
      createdAt: row.createdAt,
      ...(row.appointment === undefined
        ? {}
        : { appointment: context(row.appointment) }),
      satisfaction: satisfaction
        ? { outcome: satisfaction.outcome as string }
        : null,
    };
  });
  if (
    value.nextCursor !== null &&
    (items.length !== 50 || items.at(-1)?.id !== value.nextCursor)
  )
    throw new Error("Invalid passport cursor");
  return { items, nextCursor: value.nextCursor };
}
export function appendPassportPage(
  previous: PassportEntry[],
  page: Page,
  requested: string,
): Page {
  if (
    page.nextCursor === requested ||
    page.items.some((item) => item.id === requested)
  )
    throw new Error("Passport cursor did not advance");
  const ids = new Set(previous.map((item) => item.id));
  return {
    items: [...previous, ...page.items.filter((item) => !ids.has(item.id))],
    nextCursor: page.nextCursor,
  };
}

function passportContext(
  entries: readonly PassportEntry[],
  businessId: string,
  appointmentId: string,
  startsAt: string,
) {
  const entry = entries.find(
    (item) =>
      item.businessId === businessId &&
      item.appointmentId === appointmentId &&
      item.appointment &&
      Date.parse(item.appointment.startsAt) === Date.parse(startsAt),
  );
  return entry?.appointment;
}
export function passportServiceName(
  ...args: Parameters<typeof passportContext>
) {
  return passportContext(...args)?.service.name.trim() || null;
}
export function passportProductNames(
  ...args: Parameters<typeof passportContext>
) {
  return passportContext(...args)?.products?.join(" · ") || null;
}

export function passportVisitDate(entry: PassportEntry) {
  const instant = new Date(entry.appointment?.startsAt ?? entry.createdAt);
  const options = { day: "numeric", month: "short", year: "numeric" } as const;
  const format = (timeZone?: string) =>
    new Intl.DateTimeFormat("tr-TR", { ...options, timeZone }).formatToParts(
      instant,
    );
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(entry.appointment?.timezone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    parts = format("UTC");
  }
  const part = (key: Intl.DateTimeFormatPartTypes) =>
    parts.find(({ type }) => type === key)?.value ?? "";
  return {
    instant: instant.toISOString(),
    day: part("day"),
    month: part("month"),
    year: part("year"),
  };
}

/** Only products actually returned in the displayed care records. Do not
 * extrapolate to older pages or interpret product use as a sensitivity. */
export function passportUsedProducts(entries: readonly PassportEntry[]) {
  const unique = new Map<string, string>();
  for (const entry of entries) {
    for (const product of entry.appointment?.products ?? []) {
      const name = product.trim();
      if (!name) continue;
      const key = name.normalize("NFC").toLocaleLowerCase("tr-TR");
      if (!unique.has(key)) unique.set(key, name);
    }
  }
  return [...unique.values()];
}
