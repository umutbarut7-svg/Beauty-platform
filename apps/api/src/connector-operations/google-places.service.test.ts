import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GooglePlacesService } from "./google-places.service.js";

const model = {
  id: "actor",
  email: "synthetic@example.test",
  role: "BUSINESS_OWNER" as const,
};
const businessId = "approved-business";
const placeId = "synthetic_place";
const apiKey = "synthetic-test-key-do-not-use";

function create() {
  const assertBusinessAccess = vi.fn().mockResolvedValue(undefined);
  const transport = vi.fn();
  vi.stubGlobal("fetch", transport);
  const service = new GooglePlacesService({ assertBusinessAccess } as never);
  return { service, assertBusinessAccess, transport };
}

beforeEach(() => {
  vi.stubEnv("ORZELL_GOOGLE_PLACES_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_PLACES_PILOT_BUSINESS_ID", businessId);
  vi.stubEnv("ORZELL_GOOGLE_PLACES_PLACE_ID", placeId);
  vi.stubEnv("ORZELL_GOOGLE_PLACES_API_KEY", apiKey);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Places pilot verification", () => {
  it("does not dispatch outside the pilot, without permission, or with the pilot disabled", async () => {
    const { service, assertBusinessAccess, transport } = create();
    await expect(service.place(model, "foreign")).rejects.toThrow(
      "unavailable",
    );
    assertBusinessAccess.mockRejectedValueOnce(new Error("denied"));
    await expect(service.place(model, businessId)).rejects.toThrow("denied");
    vi.stubEnv("ORZELL_GOOGLE_PLACES_ENABLED", "false");
    await expect(service.place(model, businessId)).rejects.toThrow(
      "unavailable",
    );
    expect(assertBusinessAccess).toHaveBeenCalledWith(
      model,
      businessId,
      "settings:update",
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("requires exact matching place ID and emits only a locally defined Maps URL", async () => {
    const { service, transport } = create();
    transport.mockResolvedValueOnce(
      Response.json({ id: placeId, mapsUrl: "https://untrusted.example" }),
    );
    const result = await service.place(model, businessId);
    const url = new URL(result.place.mapsUrl);
    expect(result).toEqual({
      businessId,
      place: {
        id: placeId,
        mapsUrl: expect.stringMatching(
          /^https:\/\/www\.google\.com\/maps\/search\//,
        ),
      },
    });
    expect(url.searchParams.get("query_place_id")).toBe(placeId);
    expect(result.place.mapsUrl).not.toContain(apiKey);
    const [request, options] = transport.mock.calls[0] as [URL, RequestInit];
    expect(request.href).toBe(
      "https://places.googleapis.com/v1/places/" + placeId,
    );
    expect(options).toMatchObject({
      method: "GET",
      redirect: "error",
      headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "id" },
    });
    transport.mockResolvedValueOnce(Response.json({ id: "other" }));
    await expect(service.place(model, businessId)).rejects.toThrow(
      "unavailable",
    );
  });
});
