import type { MvpCatalog, OrzellShareTarget } from "@beauty-platform/types";

export type CustomerBookingSlot = {
  startsAt: string;
  endsAt: string;
  staffId: string;
  quote: { price: string; currency: string };
};

export function readQuotedBookingSlots(
  value: unknown,
  eligibleStaffIds: readonly string[],
): CustomerBookingSlot[] {
  if (!Array.isArray(value)) throw new Error("Invalid booking availability");
  const eligible = new Set(eligibleStaffIds);
  const seen = new Set<string>();
  return value.map((item: Partial<CustomerBookingSlot> | null) => {
    const startsAt = item?.startsAt;
    const endsAt = item?.endsAt;
    const staffId = item?.staffId;
    const quote = item?.quote;
    if (
      typeof startsAt !== "string" ||
      typeof endsAt !== "string" ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(startsAt) ||
      !/(?:Z|[+-]\d{2}:\d{2})$/.test(endsAt) ||
      !(Date.parse(endsAt) > Date.parse(startsAt)) ||
      typeof staffId !== "string" ||
      !eligible.has(staffId) ||
      typeof quote?.price !== "string" ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(quote.price) ||
      typeof quote.currency !== "string" ||
      !/^[A-Z]{3}$/.test(quote.currency)
    )
      throw new Error("Booking quote could not be verified");
    const key = `${Date.parse(startsAt)}:${staffId}`;
    if (seen.has(key)) throw new Error("Duplicate booking slot");
    seen.add(key);
    return {
      startsAt,
      endsAt,
      staffId,
      quote: { price: quote.price, currency: quote.currency },
    };
  });
}

export function staffForBooking(
  catalog: MvpCatalog,
  serviceId: string,
  locationId: string,
) {
  return catalog.staff.filter(
    (staff) =>
      staff.services.some((service) => service.serviceId === serviceId) &&
      (!locationId ||
        (Array.isArray(staff.locations) &&
          staff.locations.some(
            (location) => location.locationId === locationId,
          ))),
  );
}

export function canBookSharedSelection(
  catalog: MvpCatalog,
  target: OrzellShareTarget,
) {
  return (
    catalog.id === target.businessId &&
    !target.resultId &&
    catalog.services.some(({ id }) => id === target.serviceId) &&
    catalog.locations.some(({ id }) =>
      staffForBooking(catalog, target.serviceId, id).some(
        (staff) => !target.professionalId || staff.id === target.professionalId,
      ),
    )
  );
}

export function preferredStaffForBooking(
  catalog: MvpCatalog,
  serviceId: string,
  locationId: string,
  preferredStaffId: string,
  extraIds: readonly string[] = [],
) {
  if (!locationId || !preferredStaffId) return "";
  return (
    staffForBooking(catalog, serviceId, locationId).find(
      ({ id, services }) =>
        id === preferredStaffId &&
        extraIds.every((extra) =>
          services.some((link) => link.serviceId === extra),
        ),
    )?.id ?? ""
  );
}

export function initialBookingSelection(
  catalog: MvpCatalog,
  serviceId: string,
  preferredStaffId = "",
) {
  const options = catalog.locations.flatMap((location) =>
    staffForBooking(catalog, serviceId, location.id)
      .filter((staff) => !preferredStaffId || staff.id === preferredStaffId)
      .map((staff) => ({ locationId: location.id, staffId: staff.id })),
  );
  if (options.length === 1) return options[0]!;
  const eligibleLocations = new Set(options.map((option) => option.locationId));
  return {
    locationId:
      eligibleLocations.size === 1
        ? options[0]!.locationId
        : catalog.locations.length === 1
          ? catalog.locations[0]!.id
          : "",
    staffId: "",
  };
}

export function hasUnknownStaffLocations(
  catalog: MvpCatalog,
  serviceId: string,
) {
  return catalog.staff.some(
    (staff) =>
      staff.services.some((service) => service.serviceId === serviceId) &&
      !Array.isArray(staff.locations),
  );
}

export function locationLabel(
  location: MvpCatalog["locations"][number],
  locations: MvpCatalog["locations"],
) {
  const duplicates = locations.filter(
    (item) =>
      item.name.trim().toLocaleLowerCase("tr") ===
      location.name.trim().toLocaleLowerCase("tr"),
  );
  if (duplicates.length < 2) return location.name;
  let length = 6;
  while (
    length < location.id.length &&
    duplicates.some(
      (item) =>
        item.id !== location.id &&
        item.id.slice(-length) === location.id.slice(-length),
    )
  )
    length++;
  return `${location.name} · ${location.id.slice(-length)}`;
}

// The caller has already restricted staff to the branch and every basket line.
export function additionalServices<T extends { id: string; currency: string }>(
  services: readonly T[],
  basket: readonly T[],
  candidates: readonly {
    id: string;
    services: readonly { serviceId: string }[];
  }[],
  staffId: string,
) {
  const first = basket[0];
  if (!first || basket.length >= 4) return [];
  const chosen = new Set(basket.map((s) => s.id));
  const offered = new Set(
    candidates
      .filter((s) => !staffId || s.id === staffId)
      .flatMap((s) => s.services.map((link) => link.serviceId)),
  );
  return services.filter(
    (s) =>
      !chosen.has(s.id) && s.currency === first.currency && offered.has(s.id),
  );
}

// Keep variant details visible even when a business uses a short display name.
export function basketServiceLabel(
  service: Pick<
    MvpCatalog["services"][number],
    "name" | "subgroup" | "series" | "modelName" | "measure"
  >,
) {
  const parts = service.name
    .split("·")
    .map((part) => part.trim())
    .filter(Boolean);
  const key = (part: string) => part.toLocaleLowerCase("tr-TR");
  const seen = new Set(parts.map(key));
  for (const field of [
    service.subgroup,
    service.series,
    service.modelName,
    service.measure,
  ]) {
    for (const token of field?.split("·") ?? []) {
      const part = token.trim();
      if (!part || seen.has(key(part))) continue;
      seen.add(key(part));
      parts.push(part);
    }
  }
  return parts.join(" · ");
}
