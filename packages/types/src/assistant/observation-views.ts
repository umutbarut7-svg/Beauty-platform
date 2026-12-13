export function marketplaceObservationView(
  input: unknown,
  kind: "marketplace.demand" | "marketplace.capacity",
) {
  if (!Array.isArray(input)) return [];
  const rows: { observedAt: string; slots?: number }[] = [];
  for (const item of input.slice(0, 20)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.observedAt !== "string" ||
      !Number.isFinite(Date.parse(r.observedAt))
    )
      continue;
    if (kind === "marketplace.capacity") {
      if (
        typeof r.availableSlots !== "number" ||
        !Number.isSafeInteger(r.availableSlots) ||
        r.availableSlots < 0
      )
        continue;
      rows.push({ observedAt: r.observedAt, slots: r.availableSlots });
    } else if (
      typeof r.signalType === "string" &&
      /^[A-Za-z0-9_ -]{1,80}$/.test(r.signalType)
    ) {
      rows.push({ observedAt: r.observedAt });
    }
  }
  return rows;
}

export const professionalSources = {
  DECLARED: "Beyan edilen",
  OBSERVED: "Gözlemlenen",
  DERIVED: "Verilerden türetilen",
  INFERRED: "Çıkarım",
  VERIFIED: "Kanıt durumu doğrulanmış",
} as const;
type Source = keyof typeof professionalSources;
export function professionalTimelineView(input: unknown) {
  if (!Array.isArray(input)) return null;
  const items: { eventType: string; sourceType: Source; occurredAt: string }[] =
    [];
  for (const value of input.slice(0, 20)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const r = value as Record<string, unknown>;
    if (
      typeof r.eventType !== "string" ||
      !/^[A-Za-z0-9_ -]{1,80}$/.test(r.eventType) ||
      typeof r.sourceType !== "string" ||
      !Object.prototype.hasOwnProperty.call(
        professionalSources,
        r.sourceType,
      ) ||
      typeof r.occurredAt !== "string" ||
      !Number.isFinite(Date.parse(r.occurredAt))
    )
      continue;
    items.push({
      eventType: r.eventType,
      sourceType: r.sourceType as Source,
      occurredAt: r.occurredAt,
    });
  }
  return items;
}
