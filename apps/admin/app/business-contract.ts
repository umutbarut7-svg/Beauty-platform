import {
  financialCash,
  storefront,
  type MvpApiClient,
} from "@beauty-platform/types";
export type Business = {
  canReadFinance?: boolean;
  canWriteFinance?: boolean;
  canManageTicketOperators?: boolean;
  canManageSchedule?: boolean;
  canManageAppointments?: boolean;
  canManageInventory?: boolean;
  canReadInventory?: boolean;
  id: string;
  name: string;
  currency: string;
  timezone: string;
  isVerified: boolean;
  cover?: string;
  place?: string;
};
export function parseBusinesses(value: unknown): Business[] {
  if (!Array.isArray(value)) throw new Error("Invalid business list");
  const seen = new Set<string>();
  return value.map((raw) => {
    const b = financialCash.object(raw);
    if (
      !financialCash.resourceId(b.id) ||
      seen.has(b.id) ||
      typeof b.name !== "string" ||
      !b.name.trim() ||
      b.name.length > 500 ||
      typeof b.timezone !== "string" ||
      !b.timezone.trim() ||
      b.timezone.length > 100 ||
      typeof b.isVerified !== "boolean"
    )
      throw new Error("Invalid business");
    seen.add(b.id);
    const { cover } = storefront.storefront(b);
    const place = [b.district, b.city]
      .filter(
        (part): part is string =>
          typeof part === "string" &&
          part.trim().length > 0 &&
          part.length <= 120,
      )
      .join(" · ");
    return {
      id: b.id,
      ...(typeof b.canReadFinance === "boolean"
        ? { canReadFinance: b.canReadFinance }
        : {}),
      ...(b.canManageTicketOperators === true
        ? { canManageTicketOperators: true }
        : {}),
      ...(typeof b.canWriteFinance === "boolean"
        ? { canWriteFinance: b.canWriteFinance }
        : {}),
      ...(typeof b.canManageSchedule === "boolean"
        ? { canManageSchedule: b.canManageSchedule }
        : {}),
      ...(typeof b.canManageAppointments === "boolean"
        ? { canManageAppointments: b.canManageAppointments }
        : {}),
      ...(typeof b.canManageInventory === "boolean"
        ? { canManageInventory: b.canManageInventory }
        : {}),
      ...(typeof b.canReadInventory === "boolean"
        ? { canReadInventory: b.canReadInventory }
        : {}),
      name: b.name,
      currency: financialCash.currencyCode(b.currency),
      timezone: b.timezone,
      isVerified: b.isVerified,
      ...(cover ? { cover } : {}),
      ...(place ? { place } : {}),
    };
  });
}
export async function readBusinesses(api: Pick<MvpApiClient, "request">) {
  return parseBusinesses(await api.request<unknown>("/businesses"));
}
export function parseSession(value: unknown) {
  const u = financialCash.object(value);
  if (
    !financialCash.resourceId(u.id) ||
    typeof u.role !== "string" ||
    ![
      "SUPER_ADMIN",
      "BUSINESS_OWNER",
      "BUSINESS_ADMIN",
      "STAFF",
      "CUSTOMER",
    ].includes(u.role)
  )
    throw new Error("Invalid session");
  return { id: u.id, role: u.role };
}

export function businessToday(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return ["year", "month", "day"]
    .map((k) => parts.find((part) => part.type === k)?.value)
    .join("-");
}
