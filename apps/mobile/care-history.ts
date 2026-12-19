import type { PassportEntry } from "@beauty-platform/types";

// Compare only recorded visits to the same service in the same business.
// Never infer progress from images, names, other providers or missing pages.
export function earlierVisits(items: readonly PassportEntry[]) {
  const result = new Map<string, PassportEntry>();
  const prior = new Map<string, PassportEntry>();
  for (const item of [...items]
    .filter(
      (x) =>
        x.appointment?.serviceId &&
        !x.appointment.combinedVisit &&
        Number.isFinite(Date.parse(x.appointment.startsAt)),
    )
    .sort(
      (a, b) =>
        Date.parse(a.appointment!.startsAt) -
        Date.parse(b.appointment!.startsAt),
    )) {
    const key = JSON.stringify([item.businessId, item.appointment!.serviceId]);
    const earlier = prior.get(key);
    if (
      earlier &&
      earlier.appointmentId !== item.appointmentId &&
      Date.parse(earlier.appointment!.startsAt) <
        Date.parse(item.appointment!.startsAt)
    )
      result.set(item.id, earlier);
    prior.set(key, item);
  }
  return result;
}
