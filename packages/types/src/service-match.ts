import { discoverySearchKey } from "./discovery-search-key.js";
import { parseGoogleRating, type GoogleRating } from "./google-places.js";
import { hasAsciiControlCharacters } from "./control-characters.js";
import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";
import {
  parsePublishedShareService,
  type PublishedShareService,
} from "./published-share-service.js";
import type { OrzellShareTarget } from "./everywhere-link.js";
export type ServiceMatchInput = {
  service: string;
  city: string;
  verifiedOnly: boolean;
};
const normalize = (v: string) =>
  v.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
export function serviceMatchRequest(input: ServiceMatchInput, cursor?: string) {
  const service = normalize(input.service),
    city = normalize(input.city);
  if (
    service.length < 2 ||
    service.length > 120 ||
    city.length > 100 ||
    hasAsciiControlCharacters(service + city) ||
    typeof input.verifiedOnly !== "boolean" ||
    (cursor !== undefined && (!cursor || cursor.length > 500))
  )
    throw new Error("Invalid match request");
  return {
    source: "TEXT" as const,
    entityType: "SERVICE" as const,
    service,
    ...(city ? { city } : {}),
    verifiedOnly: input.verifiedOnly,
    sort: "RELEVANCE" as const,
    limit: 20,
    ...(cursor ? { cursor } : {}),
  };
}
const label = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= 500;
const price = (v: unknown): v is string =>
  typeof v === "string" && /^\d{1,10}(?:\.\d{1,2})?$/.test(v);
export type MatchService = {
  id: string;
  name: string;
  price: string;
  currency: string;
  durationMinutes: number;
};
import { storefront, type Storefront } from "./storefront.js";
export type ServiceMatch = Storefront & {
  googleRating?: GoogleRating;
  businessId: string;
  name: string;
  verified: boolean;
  city: string | null;
  services: MatchService[];
};
export function parseServiceMatches(raw: unknown, input: ServiceMatchInput) {
  const request = serviceMatchRequest(input),
    r = object(raw),
    meta = object(r.meta);
  if (
    r.provider !== "DATABASE" ||
    r.fallbackUsed !== false ||
    !Array.isArray(r.items) ||
    r.items.length > 20 ||
    typeof meta.noMatch !== "boolean" ||
    meta.noMatch !== (r.items.length === 0) ||
    meta.availabilityEvaluated !== false ||
    !(
      r.nextCursor === null ||
      (typeof r.nextCursor === "string" &&
        r.nextCursor.length > 0 &&
        r.nextCursor.length <= 500)
    ) ||
    (meta.noMatch && r.nextCursor !== null)
  )
    throw new Error("Invalid match response");
  const seen = new Set<string>(),
    serviceIds = new Set<string>();
  const items: ServiceMatch[] = r.items.map((v) => {
    const x = object(v);
    if (
      !resourceId(x.businessId) ||
      seen.has(x.businessId) ||
      !label(x.name) ||
      typeof x.verified !== "boolean" ||
      (input.verifiedOnly && !x.verified) ||
      !(x.city === null || label(x.city)) ||
      !Array.isArray(x.services) ||
      x.services.length < 1 ||
      x.services.length > 10
    )
      throw new Error("Invalid matching business");
    seen.add(x.businessId);
    const services: MatchService[] = x.services.map((v) => {
      const s = object(v);
      if (
        !resourceId(s.id) ||
        serviceIds.has(s.id) ||
        !label(s.name) ||
        !discoverySearchKey(s.name).includes(
          discoverySearchKey(request.service),
        ) ||
        !price(s.price) ||
        typeof s.currency !== "string" ||
        !/^[A-Z]{3}$/.test(s.currency) ||
        typeof s.durationMinutes !== "number" ||
        !Number.isInteger(s.durationMinutes) ||
        s.durationMinutes < 1 ||
        s.durationMinutes > 1440
      )
        throw new Error("Invalid matching service");
      serviceIds.add(s.id);
      return {
        id: s.id,
        name: s.name,
        price: s.price,
        currency: s.currency,
        durationMinutes: s.durationMinutes,
      };
    });
    const googleRating = parseGoogleRating(x.googleRating);
    return {
      ...storefront({
        coverImageUrl: x.coverImageUrl,
        logoUrl: x.logoUrl,
        latitude: x.latitude,
        longitude: x.longitude,
      }),
      ...(googleRating ? { googleRating } : {}),
      businessId: x.businessId,
      name: x.name,
      verified: x.verified,
      city: x.city,
      services,
    };
  });
  return { items, nextCursor: r.nextCursor, noMatch: meta.noMatch };
}
export async function readServiceMatches(
  api: Pick<MvpApiClient, "request">,
  input: ServiceMatchInput,
  cursor?: string,
) {
  const request = serviceMatchRequest(input, cursor);
  return parseServiceMatches(
    await api.request<unknown>("/discovery/match", "POST", request),
    input,
  );
}
// A business result is NOT proof that a particular professional offers a particular service.
export async function readMatchPublication(
  api: Pick<MvpApiClient, "request">,
  match: ServiceMatch,
  serviceId: string,
  selection?: { city?: string; professionalId?: string },
): Promise<PublishedShareService> {
  const { city, professionalId } = selection ?? {};
  if (
    !resourceId(match.businessId) ||
    !resourceId(serviceId) ||
    (professionalId !== undefined && !resourceId(professionalId)) ||
    !match.services.some((s) => s.id === serviceId)
  )
    throw new Error("Invalid match selection");
  const target = {
    businessId: match.businessId,
    serviceId,
    ...(professionalId ? { professionalId } : {}),
  };
  const query = new URLSearchParams(target);
  const selectedCity = city?.trim();
  if (selectedCity) query.set("city", selectedCity);
  const published = parsePublishedShareService(
    await api.request<unknown>("/discovery/shared-service?" + query),
    target,
  );
  if (!published) throw new Error("Publication not verified");
  return selectedCity
    ? filterPublicationByCity(published, selectedCity)
    : published;
}
export function filterPublicationByCity(
  published: PublishedShareService,
  city: string,
) {
  const selected = discoverySearchKey(city);
  if (!selected) return published;
  return {
    ...published,
    locations: published.locations.filter(
      (location) =>
        location.city && discoverySearchKey(location.city) === selected,
    ),
  };
}

export function matchBookingPath(
  published: PublishedShareService,
  professionalId: string,
) {
  if (
    !published.professionals.some((p) => p.id === professionalId) ||
    !published.locations.length
  )
    throw new Error("Professional or location unavailable");
  const target: OrzellShareTarget = {
    businessId: published.business.id,
    serviceId: published.service.id,
    professionalId,
  };
  if (![target.businessId, target.serviceId, professionalId].every(resourceId))
    throw new Error("Invalid booking target");
  return (
    "/discover/service?" +
    new URLSearchParams({
      businessId: target.businessId,
      serviceId: target.serviceId,
      professionalId,
    })
  );
}

export type ExpertOrder = "default" | "price" | "duration";
export function orderExperts<
  T extends { price: string; durationMinutes: number },
>(experts: readonly T[], by: ExpertOrder) {
  const copy = [...experts];
  const amount = (x: T) => Math.round(Number(x.price) * 100);
  if (by === "default") return copy;
  return copy.sort((a, b) =>
    by === "price"
      ? amount(a) - amount(b) || a.durationMinutes - b.durationMinutes
      : a.durationMinutes - b.durationMinutes || amount(a) - amount(b),
  );
}
