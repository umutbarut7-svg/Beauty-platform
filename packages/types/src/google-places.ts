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

export type GoogleRating = {
  average: number | null;
  count: number;
  writeUrl: string | null;
};

export function parseGoogleRating(raw: unknown): GoogleRating | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const { average, count, writeUrl } = raw as Partial<GoogleRating>;
  if (average === undefined) return;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
    return;
  if (
    average === null
      ? count !== 0
      : typeof average !== "number" ||
        !Number.isFinite(average) ||
        average < 1 ||
        average > 5 ||
        !count
  )
    return;
  const safe =
    typeof writeUrl === "string" &&
    writeUrl.length <= 2048 &&
    /^https:\/\/www\.google\.com\/maps\/place\/[^\s?#\\]*\/data=![\w!:.%-]+$/.test(
      writeUrl,
    ) &&
    !writeUrl.includes("..");
  if (average === null && !safe) return;
  return { average, count, writeUrl: safe ? writeUrl : null };
}

export function googleRatingLabel(value: GoogleRating) {
  return value.average === null
    ? "Google Maps · Henüz puan yok"
    : `Google Maps ★ ${value.average.toFixed(1).replace(".", ",")} (${value.count})`;
}
