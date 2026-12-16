import { storefront, type DiscoverySearchResult } from "@beauty-platform/types";

export type LocalVenue = DiscoverySearchResult & storefront.Storefront;
export type LocalPage = { city: string; district: string; items: LocalVenue[] };
export function localQuery(city: string, district: string) {
  const params = new URLSearchParams({ city: city.trim(), limit: "8" });
  if (district.trim()) params.set("district", district.trim());
  return "/discovery/businesses?" + params.toString();
}
export function localVenues(items: DiscoverySearchResult[]) {
  const seen = new Set<string>();
  return items.flatMap((row) => {
    if (
      !row ||
      typeof row.businessId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(row.businessId) ||
      seen.has(row.businessId) ||
      typeof row.name !== "string" ||
      !row.name.trim() ||
      [row.city, row.district].some(
        (x) => x != null && typeof x !== "string",
      ) ||
      !Array.isArray(row.professionals) ||
      !Array.isArray(row.services)
    )
      return [];
    seen.add(row.businessId);
    const { cover, point } = storefront.storefront(row);
    return [{ ...row, cover, point }];
  });
}
