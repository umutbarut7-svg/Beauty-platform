import { object, resourceId } from "./finance/financial-cash.js";
import type { MvpApiClient } from "./mvp-client.js";

export async function verifyGooglePlace(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
) {
  if (!resourceId(businessId)) throw new Error("Invalid business scope");
  const response = object(
    await api.request<unknown>(
      `/businesses/${businessId}/connectors/google-places/place`,
    ),
  );
  const place = object(response.place);
  if (
    response.businessId !== businessId ||
    typeof place.id !== "string" ||
    !/^[A-Za-z0-9_-]{1,512}$/.test(place.id) ||
    typeof place.mapsUrl !== "string" ||
    place.mapsUrl.length > 1024
  )
    throw new Error("Invalid Google place receipt");
  const url = new URL("https://www.google.com/maps/search/");
  url.search = new URLSearchParams({
    api: "1",
    query: "Google Maps",
    query_place_id: place.id,
  }).toString();
  if (place.mapsUrl !== url.href) throw new Error("Invalid Google Maps URL");
  return { mapsUrl: url.href };
}
