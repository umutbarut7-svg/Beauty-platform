import { expect, it } from "vitest";
import type { DiscoverySearchResult } from "@beauty-platform/types";
import { localQuery, localVenues } from "./local-venues";

const venue = {
  businessId: "abc",
  name: "Salon",
  professionals: [],
  services: [],
  coverImageUrl: "https://media.example.org/salon.jpg",
} as unknown as DiscoverySearchResult;

it("scopes a search to the selected area without sending device coordinates", () => {
  const url = new URL(
    localQuery(" İstanbul ", " Kadıköy & Moda "),
    "https://example.org",
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    city: "İstanbul",
    district: "Kadıköy & Moda",
    limit: "8",
  });
  expect(localQuery("İzmir", " ")).not.toContain("district");
});
it("keeps the published cover, drops duplicate and unsafe catalog identifiers", () => {
  const cards = localVenues([
    venue,
    venue,
    { ...venue, businessId: "../other" },
  ]);
  expect(cards).toHaveLength(1);
  expect(cards[0]?.cover).toBe(venue.coverImageUrl);
});
it("rejects raw or unsafe photo overrides and preserves a valid logo fallback", () => {
  const bad = {
    ...venue,
    coverImageUrl: "http://media.example.org/x",
    cover: "https://other.example.org/x",
  };
  expect(localVenues([bad])[0]?.cover).toBeUndefined();
  const logoUrl = "https://media.example.org/logo.jpg";
  expect(localVenues([{ ...bad, logoUrl }])[0]?.cover).toBe(logoUrl);
});
