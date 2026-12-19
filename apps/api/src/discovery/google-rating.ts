import { googlePlaces } from "@beauty-platform/types";
import type { SearchCandidate } from "./search-provider.js";

// Keep public visibility separate from the existing admin-only ID check.
export async function googleRatingFor(
  candidate: Pick<SearchCandidate, "id" | "ratingsHidden"> & {
    locations: { id: string }[];
  },
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): Promise<{ googleRating?: googlePlaces.GoogleRating }> {
  const place = env.ORZELL_GOOGLE_PLACES_PLACE_ID;
  const key = env.ORZELL_GOOGLE_PLACES_API_KEY;
  if (
    env.ORZELL_GOOGLE_PLACES_ENABLED !== "true" ||
    env.ORZELL_GOOGLE_PUBLIC_RATING_ENABLED !== "true" ||
    !candidate.id ||
    candidate.id !== env.ORZELL_GOOGLE_PLACES_PILOT_BUSINESS_ID ||
    candidate.ratingsHidden !== false ||
    candidate.locations.length !== 1 ||
    !env.ORZELL_GOOGLE_PUBLIC_RATING_LOCATION_ID ||
    candidate.locations[0]?.id !==
      env.ORZELL_GOOGLE_PUBLIC_RATING_LOCATION_ID ||
    !place ||
    !/^[A-Za-z0-9_-]{1,512}$/.test(place) ||
    !key ||
    !/^[A-Za-z0-9_-]{20,128}$/.test(key)
  )
    return {};
  try {
    const res = await request(
      "https://places.googleapis.com/v1/places/" + place,
      {
        headers: {
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask":
            "id,rating,userRatingCount,googleMapsLinks.writeAReviewUri,attributions",
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(1800),
      },
    );
    if (!res.ok || !res.body) return {};
    const reader = res.body.getReader();
    let size = 0,
      raw = "";
    const decoder = new TextDecoder();
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return {};
      }
      raw += decoder.decode(part.value, { stream: true });
    }
    const result = JSON.parse(raw + decoder.decode()) as {
      id?: unknown;
      rating?: unknown;
      userRatingCount?: unknown;
      googleMapsLinks?: { writeAReviewUri?: unknown };
      attributions?: unknown;
    };
    if (
      result?.id !== place ||
      (result.attributions !== undefined &&
        (!Array.isArray(result.attributions) || result.attributions.length))
    )
      return {};
    const googleRating = googlePlaces.parseGoogleRating({
      average: result.rating ?? null,
      count: result.userRatingCount ?? 0,
      writeUrl: result.googleMapsLinks?.writeAReviewUri,
    });
    return googleRating ? { googleRating } : {};
  } catch {
    return {};
  }
}
