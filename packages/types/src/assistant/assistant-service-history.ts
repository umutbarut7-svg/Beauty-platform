export type CompletedServiceCard = {
  appointmentId: string;
  serviceId: string;
  startsAt: string;
};
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
export function completedServiceHistory(value: unknown): {
  state: "unavailable" | "empty" | "available";
  items: CompletedServiceCard[];
} {
  if (!Array.isArray(value)) return { state: "unavailable", items: [] };
  const items: CompletedServiceCard[] = [];
  const seen = new Set<string>();
  for (const entry of value.slice(0, 20)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (
      row.status !== "COMPLETED" ||
      !id(row.id) ||
      !id(row.serviceId) ||
      typeof row.startsAt !== "string" ||
      !Number.isFinite(Date.parse(row.startsAt)) ||
      seen.has(row.id)
    )
      continue;
    seen.add(row.id);
    items.push({
      appointmentId: row.id,
      serviceId: row.serviceId,
      startsAt: row.startsAt,
    });
  }
  return {
    state: items.length ? "available" : value.length ? "unavailable" : "empty",
    items,
  };
}
// Appointment history only. No verified outcome, photo, price or payment is implied.
// Resolve service names using the existing authorized catalog; do not display IDs.
// Rebooking must use current service availability and explicit user selection.
