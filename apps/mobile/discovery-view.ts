import { googlePlaces, storefront } from "@beauty-platform/types";

export type DiscoveryPlace = storefront.Storefront & {
  businessId: string;
  name: string;
  verified?: boolean;
  city?: string | null;
  district?: string | null;
  rating?: unknown;
  googleRating?: unknown;
};

export function orzellScore(raw: unknown) {
  if (!raw || typeof raw !== "object") return undefined;
  const { average, count } = raw as { average?: unknown; count?: unknown };
  if (
    typeof average !== "number" ||
    !Number.isFinite(average) ||
    average < 1 ||
    average > 5 ||
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 1
  )
    return undefined;
  return { average, count };
}

export function region(place: DiscoveryPlace) {
  return [place.district, place.city]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" · ");
}

export type RatingSort = "default" | "orzell" | "google";

// Filter only published results already loaded. Never infer a user's location,
// a distance, or a combined score from two independent review sources.
export function mapResults<T extends DiscoveryPlace>(
  rows: readonly T[],
  facet: storefront.Facet,
  selectedRegion: string,
  order: RatingSort,
) {
  const located = rows.filter(
    (row) => !!row.point && !!storefront.storefront(row.point).point,
  );
  const regions = [...new Set(located.map(region).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, "tr"),
  );
  const filtered = storefront
    .visible(located, facet)
    .filter((row) => !selectedRegion || region(row) === selectedRegion);
  if (order !== "default") {
    const score = (row: T) =>
      order === "orzell"
        ? orzellScore(row.rating)
        : googlePlaces.parseGoogleRating(row.googleRating);
    filtered.sort((a, b) => {
      const x = score(a),
        y = score(b);
      return (
        (y?.average ?? 0) - (x?.average ?? 0) ||
        (y?.count ?? 0) - (x?.count ?? 0)
      );
    });
  }
  return { located, regions, filtered };
}
