type Area = "HAIR" | "SKIN" | "NAIL";
export function scopedVisualPhoto(
  value: unknown,
  area: Area,
): value is { id: string; area: Area } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    row.area === area &&
    typeof row.id === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(row.id)
  );
}
export function scopedVisualConsent(
  value: unknown,
  area: Area,
  policyVersion: string,
): value is { id: string; area: Area; policyVersion: string } {
  return (
    scopedVisualPhoto(value, area) &&
    (value as { policyVersion?: unknown }).policyVersion === policyVersion &&
    !!policyVersion.trim()
  );
}
