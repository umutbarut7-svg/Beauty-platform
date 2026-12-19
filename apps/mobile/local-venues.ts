import { storefront, type DiscoverySearchResult } from "@beauty-platform/types";

export type LocalVenue = DiscoverySearchResult & storefront.Storefront;
export type LocalScope = { city: string; district: string };
export type LocalPage = LocalScope & {
  items: LocalVenue[];
  nextCursor: string | null;
};
export function localQuery(city: string, district: string, cursor?: string) {
  const params = new URLSearchParams({ city: city.trim(), limit: "8" });
  if (district.trim()) params.set("district", district.trim());
  if (cursor) {
    if (cursor.length > 500 || !cursor.trim())
      throw new Error("Invalid regional cursor");
    params.set("cursor", cursor);
  }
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

/** Keep the selected public area and cursor together. No device location is
 * requested, and an area page must not be paginated as a text search. */
export function localPage(
  scope: LocalScope,
  response: { items: DiscoverySearchResult[]; nextCursor: string | null },
  previousCursor?: string,
): LocalPage {
  const { nextCursor } = response;
  if (
    nextCursor !== null &&
    (typeof nextCursor !== "string" ||
      !nextCursor.trim() ||
      nextCursor.length > 500 ||
      nextCursor === previousCursor)
  )
    throw new Error("Regional cursor did not advance");
  return {
    city: scope.city.trim(),
    district: scope.district.trim(),
    items: localVenues(response.items),
    nextCursor,
  };
}
