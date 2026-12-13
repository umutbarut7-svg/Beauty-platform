import { expect, it, vi } from "vitest";
import { verifyGooglePlace } from "./google-places.js";

it("accepts only the exact Google Maps URL for the authorized tenant and place", async () => {
  const mapsUrl =
    "https://www.google.com/maps/search/?api=1&query=Google+Maps&query_place_id=local_id";
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      businessId: "business",
      place: { id: "local_id", mapsUrl },
    })
    .mockResolvedValueOnce({
      businessId: "foreign",
      place: { id: "local_id", mapsUrl },
    })
    .mockResolvedValueOnce({
      businessId: "business",
      place: { id: "local_id", mapsUrl: mapsUrl + "&unexpected=1" },
    });
  await expect(verifyGooglePlace({ request }, "business")).resolves.toEqual({
    mapsUrl,
  });
  expect(request).toHaveBeenCalledWith(
    "/businesses/business/connectors/google-places/place",
  );
  await expect(verifyGooglePlace({ request }, "business")).rejects.toThrow(
    "place receipt",
  );
  await expect(verifyGooglePlace({ request }, "business")).rejects.toThrow(
    "Maps URL",
  );
});
