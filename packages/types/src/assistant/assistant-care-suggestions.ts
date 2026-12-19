export type CareSuggestion =
  | { kind: "service"; serviceId: string; expiresAt: string }
  | {
      kind: "maintenance";
      windowStart: string;
      windowEnd: string;
      serviceId?: string;
      expiresAt: string;
    };
function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
function validServiceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
function timestamp(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(v) &&
    Number.isFinite(Date.parse(v))
  );
}
export function careSuggestions(input: unknown, now: number): CareSuggestion[] {
  if (!Number.isFinite(now)) return [];
  const result: CareSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of (Array.isArray(input) ? input : [input]).slice(0, 20)) {
    const row = record(item);
    if (
      !row ||
      row.status !== "ACTIVE" ||
      !timestamp(row.validFrom) ||
      !timestamp(row.expiresAt) ||
      Date.parse(row.validFrom) > now ||
      Date.parse(row.expiresAt) <= now ||
      typeof row.predictionType !== "string" ||
      seen.has(row.predictionType)
    )
      continue;
    const v = record(row.predictedValue);
    if (!v) continue;
    if (
      row.predictionType === "NEXT_LIKELY_SERVICE" &&
      validServiceId(v.serviceId)
    ) {
      result.push({
        kind: "service",
        serviceId: v.serviceId,
        expiresAt: row.expiresAt,
      });
      seen.add(row.predictionType);
    } else if (
      row.predictionType === "MAINTENANCE_REFRESH_NEED" &&
      timestamp(v.windowStart) &&
      timestamp(v.windowEnd) &&
      Date.parse(v.windowEnd) >= Date.parse(v.windowStart) &&
      Date.parse(v.windowEnd) > now &&
      Date.parse(v.windowStart) < Date.parse(row.expiresAt)
    ) {
      result.push({
        kind: "maintenance",
        windowStart: v.windowStart,
        windowEnd:
          Date.parse(v.windowEnd) > Date.parse(row.expiresAt)
            ? row.expiresAt
            : v.windowEnd,
        ...(validServiceId(v.serviceId) ? { serviceId: v.serviceId } : {}),
        expiresAt:
          Date.parse(v.windowEnd) < Date.parse(row.expiresAt)
            ? v.windowEnd
            : row.expiresAt,
      });
      seen.add(row.predictionType);
    }
  }
  return result;
}
// Historical recurrence suggestions only, not medical advice or a required treatment.
// No automatic refresh, notifications, booking, or customer targeting.
// Resolve service availability through the current authorized catalog before selection.
