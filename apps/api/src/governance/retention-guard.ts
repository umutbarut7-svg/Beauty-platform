export function validRetentionWindow(
  createdAt: Date,
  now: Date,
  days: number,
): boolean {
  const created = createdAt.getTime();
  const current = now.getTime();
  const duration = days * 86_400_000;
  return (
    Number.isFinite(created) &&
    Number.isFinite(current) &&
    current >= created &&
    Number.isSafeInteger(days) &&
    days >= 0 &&
    Number.isSafeInteger(duration) &&
    Number.isSafeInteger(created + duration) &&
    Math.abs(created + duration) <= 8_640_000_000_000_000
  );
}
