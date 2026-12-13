/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";

const placeIdPattern = /^[A-Za-z0-9_-]{1,512}$/;
const apiKeyPattern = /^[A-Za-z0-9_-]{20,128}$/;

function unavailable() {
  return new ServiceUnavailableException("Google Places pilot unavailable");
}

@Injectable()
export class GooglePlacesService {
  constructor(private readonly permissions: PermissionsService) {}

  async place(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );

    const {
      ORZELL_GOOGLE_PLACES_ENABLED: enabled,
      ORZELL_GOOGLE_PLACES_PILOT_BUSINESS_ID: pilotBusiness,
      ORZELL_GOOGLE_PLACES_PLACE_ID: placeId,
      ORZELL_GOOGLE_PLACES_API_KEY: apiKey,
    } = process.env;
    if (
      enabled !== "true" ||
      !pilotBusiness ||
      businessId !== pilotBusiness ||
      !placeId ||
      !placeIdPattern.test(placeId) ||
      !apiKey ||
      !apiKeyPattern.test(apiKey)
    )
      throw unavailable();

    try {
      const response = await fetch(
        new URL("https://places.googleapis.com/v1/places/" + placeId),
        {
          method: "GET",
          headers: {
            accept: "application/json",
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": "id",
          },
          redirect: "error",
          signal: AbortSignal.timeout(5_000),
        },
      );
      const reader = response.body?.getReader();
      if (!response.ok || !reader) throw unavailable();
      const decoder = new TextDecoder();
      let raw = "";
      let bytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 4096) {
          await reader.cancel();
          throw unavailable();
        }
        raw += decoder.decode(value, { stream: true });
      }
      const result: unknown = JSON.parse(raw + decoder.decode());
      if (
        !result ||
        typeof result !== "object" ||
        Array.isArray(result) ||
        !("id" in result) ||
        result.id !== placeId
      )
        throw unavailable();
    } catch {
      throw unavailable();
    }
    const maps = new URL("https://www.google.com/maps/search/");
    maps.search = new URLSearchParams({
      api: "1",
      query: "Google Maps",
      query_place_id: placeId,
    }).toString();
    return { businessId, place: { id: placeId, mapsUrl: maps.href } };
  }
}
