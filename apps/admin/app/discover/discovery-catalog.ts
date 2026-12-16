import { discoveryCategories, storefront } from "@beauty-platform/types";
import type {
  DiscoverySearchResponse,
  MvpApiClient,
} from "@beauty-platform/types";

export type CatalogSearchMode = "business" | "professional";

export async function readCatalogMatches(
  api: Pick<MvpApiClient, "request">,
  mode: CatalogSearchMode | "service",
  name: string,
  city: string,
  verifiedOnly: boolean,
  cursor?: string,
  filter: discoveryCategories.DiscoveryCategoryFilter | null = null,
) {
  const query = discoveryCategories.discoveryQueryParams(
    mode,
    name,
    filter,
    cursor,
  );
  query.set("verifiedOnly", String(verifiedOnly));
  if (city.trim()) query.set("city", city.trim());

  const path = {
    service: "services",
    business: "businesses",
    professional: "professionals",
  }[mode];
  const result = await api.request<DiscoverySearchResponse>(
    `/discovery/${path}?${query}`,
  );
  return {
    items: result.items.map(
      ({
        businessId,
        name,
        verified,
        city,
        district,
        description,
        services,
        professionals,
        coverImageUrl,
        logoUrl,
        latitude,
        longitude,
        googleRating,
      }) => ({
        ...storefront.storefront({
          coverImageUrl,
          logoUrl,
          latitude,
          longitude,
        }),
        ...(googleRating ? { googleRating } : {}),
        businessId,
        name,
        verified,
        city,
        district,
        description,
        services: [...services],
        professionals: [...professionals],
      }),
    ),
    nextCursor: result.nextCursor,
    noMatch: result.meta.noMatch,
  };
}

export const categoryOptions = discoveryCategories.categoryOptions;
