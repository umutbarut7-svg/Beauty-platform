import type {
  DiscoverySearchResponse,
  MvpApiClient,
} from "@beauty-platform/types";

export type CatalogSearchMode = "business" | "professional";

export async function readCatalogMatches(
  api: Pick<MvpApiClient, "request">,
  mode: CatalogSearchMode,
  name: string,
  city: string,
  verifiedOnly: boolean,
  cursor?: string,
) {
  const query = new URLSearchParams({
    [mode]: name.trim(),
    verifiedOnly: String(verifiedOnly),
    limit: "20",
  });
  if (city.trim()) query.set("city", city.trim());
  if (cursor) query.set("cursor", cursor);

  const path = mode === "business" ? "businesses" : "professionals";
  const result = await api.request<DiscoverySearchResponse>(
    `/discovery/${path}?${query}`,
  );
  return {
    items: result.items.map(
      ({ businessId, name, verified, city, services, professionals }) => ({
        businessId,
        name,
        verified,
        city,
        services: [...services],
        professionals: [...professionals],
      }),
    ),
    nextCursor: result.nextCursor,
    noMatch: result.meta.noMatch,
  };
}
