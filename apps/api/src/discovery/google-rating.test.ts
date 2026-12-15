import { describe, it, expect, vi } from "vitest";
import { googleRatingFor } from "./google-rating.js";
import { googlePlaces } from "@beauty-platform/types";

const env = {
  ORZELL_GOOGLE_PLACES_ENABLED: "true",
  ORZELL_GOOGLE_PUBLIC_RATING_ENABLED: "true",
  ORZELL_GOOGLE_PLACES_PILOT_BUSINESS_ID: "b",
  ORZELL_GOOGLE_PUBLIC_RATING_LOCATION_ID: "loc",
  ORZELL_GOOGLE_PLACES_PLACE_ID: "place1",
  ORZELL_GOOGLE_PLACES_API_KEY: "x".repeat(24),
};
const row = {
  id: "b",
  ratingsHidden: false,
  locations: [
    {
      id: "loc",
      name: "Salon",
      city: "İstanbul",
      district: null,
      latitude: null,
      longitude: null,
    },
  ],
};
const writeUrl =
  "https://www.google.com/maps/place//data=!4m3!3m2!1s0x1:0x2!12e1";
const data = {
  id: "place1",
  rating: 4.8,
  userRatingCount: 512,
  googleMapsLinks: { writeAReviewUri: writeUrl },
};
describe("Google Maps discovery rating", () => {
  it("never contacts Google by default, for hidden, ambiguous or unrelated records", async () => {
    const request = vi.fn();
    for (const item of [
      { ...row, id: "other" },
      { ...row, ratingsHidden: true },
      { ...row, locations: [] },
      { ...row, locations: [...row.locations, ...row.locations] },
      { ...row, locations: [{ ...row.locations[0]!, id: "other" }] },
    ]) {
      expect(await googleRatingFor(item, env, request)).toEqual({});
    }
    await googleRatingFor(
      row,
      { ...env, ORZELL_GOOGLE_PUBLIC_RATING_ENABLED: "false" },
      request,
    );
    expect(request).not.toHaveBeenCalled();
  });
  it("uses Google's aggregate only and never posts stars", async () => {
    const request = vi.fn().mockResolvedValue(Response.json(data));
    const result = await googleRatingFor(row, env, request);
    expect(result).toEqual({
      googleRating: { average: 4.8, count: 512, writeUrl },
    });
    expect(googlePlaces.googleRatingLabel(result.googleRating!)).toBe(
      "Google Maps ★ 4,8 (512)",
    );
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "https://places.googleapis.com/v1/places/place1",
      expect.objectContaining({ redirect: "error", cache: "no-store" }),
    );
  });
  it("drops invalid ratings, provider errors, mismatches and untrusted links", async () => {
    for (const value of [
      { ...data, id: "other" },
      { ...data, rating: 6 },
      { ...data, userRatingCount: -1 },
      { ...data, attributions: [{}] },
      { ...data, extra: "x".repeat(9000) },
    ]) {
      expect(
        await googleRatingFor(row, env, async () => Response.json(value)),
      ).toEqual({});
    }
    expect(
      await googleRatingFor(row, env, async () => {
        throw new Error("timeout");
      }),
    ).toEqual({});
    expect(
      googlePlaces.parseGoogleRating({
        average: 4,
        count: 1,
        writeUrl: "https://example.com",
      })?.writeUrl,
    ).toBeNull();
    expect(
      googlePlaces.parseGoogleRating({ average: null, count: 0, writeUrl }),
    ).toEqual({ average: null, count: 0, writeUrl });
  });
});
