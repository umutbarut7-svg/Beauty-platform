export function todayIso(offset = 0, timeZone?: string, now = new Date()) {
  if (timeZone) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const part = (type: string) =>
      parts.find((item) => item.type === type)?.value;
    const date = new Date(
      `${part("year")}-${part("month")}-${part("day")}T12:00:00Z`,
    );
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }
  const date = new Date(now);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Validate calendar days without Date's silent overflow (for example February 31). */
export function bookingDateError(value: string, today = todayIso()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    return "Tarihi YYYY-MM-DD biçiminde girin.";
  const parsed = new Date(value + "T12:00:00Z");
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    return "Geçerli bir takvim tarihi girin.";
  if (value < today) return "Bugün veya ileri bir tarih seçin.";
  return null;
}
