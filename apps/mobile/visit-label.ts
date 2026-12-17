type Visit = {
  id: string;
  businessId: string;
  startsAt: string;
  own?: {
    id: string;
    businessId: string;
    businessName: string;
    locationName: string | null;
    timezone: string;
    staffName?: string;
  };
};
type Shop = { id: string; timezone?: string };

// A customer can have visits in multiple timezones on the same page.
export function visitContext(visit: Visit, shop?: Shop | null) {
  const own = visit.own;
  if (own) {
    if (own.businessId !== visit.businessId || own.id !== visit.id)
      return { zone: undefined, place: "" };
    return {
      zone: own.timezone,
      place: [
        own.businessName,
        own.locationName === own.businessName ? null : own.locationName,
        own.staffName,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }
  return {
    zone: shop?.id === visit.businessId ? shop.timezone : undefined,
    place: "",
  };
}
export function visitTime(
  visit: Visit,
  shop?: Shop | null,
  value = visit.startsAt,
) {
  const { zone } = visitContext(visit, shop);
  const options = {
    year: "numeric",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  } as const;
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return "Tarih doğrulanamadı";
  if (zone)
    try {
      return (
        instant.toLocaleString("tr-TR", { ...options, timeZone: zone }) +
        " · " +
        zone
      );
    } catch {
      // Unknown timezone on an older device. Always label the explicit fallback.
    }
  return (
    instant.toLocaleString("tr-TR", { ...options, timeZone: "UTC" }) + " · UTC"
  );
}
