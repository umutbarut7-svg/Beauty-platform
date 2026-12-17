// Date.parse can silently roll a nonexistent day into the next month.
// Compare the written calendar date before applying the sender's offset.
export function activeWindow(expiresAt: unknown, now = Date.now()) {
  if (
    typeof expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      expiresAt,
    )
  )
    return false;
  const date = expiresAt.slice(0, 10);
  const day = Date.parse(date + "T00:00:00Z");
  return (
    Number.isFinite(day) &&
    new Date(day).toISOString().slice(0, 10) === date &&
    Date.parse(expiresAt) > now
  );
}
