import { hasAsciiControlCharacters } from "./control-characters.js";
import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";
import { readMatchPublication, type ServiceMatch } from "./service-match.js";
const path = "/discovery/result-demands";
type Api = Pick<MvpApiClient, "request">;
const label = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= max &&
  !hasAsciiControlCharacters(v);
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
export function prepareDemand(
  service: string,
  city: string,
  consent: boolean,
  notifyInApp: boolean,
) {
  const s = service.normalize("NFC").trim(),
    c = city.normalize("NFC").trim();
  if (
    !label(s, 120) ||
    !label(c, 100) ||
    s.length < 2 ||
    c.length < 2 ||
    consent !== true ||
    typeof notifyInApp !== "boolean"
  )
    throw new Error("Hizmet, şehir ve açık onay gerekli.");
  return { service: s, city: c, consent: true as const, notifyInApp };
}
export function parseDemands(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 20)
    throw new Error("Invalid demands");
  const seen = new Set<string>();
  return raw.map((v) => {
    const r = object(v);
    if (
      !resourceId(r.id) ||
      seen.has(r.id) ||
      !label(r.service, 120) ||
      !label(r.city, 100) ||
      !label(r.resultSkill, 64) ||
      typeof r.status !== "string" ||
      !["PENDING", "OPTIONS_FOUND", "REVIEWED"].includes(r.status) ||
      (r.matchNoticeAt !== undefined && !date(r.matchNoticeAt))
    )
      throw new Error("Invalid demand");
    seen.add(r.id);
    return {
      id: r.id,
      service: r.service,
      city: r.city,
      resultSkill: r.resultSkill,
      status: r.status,
    };
  });
}
export async function readDemands(api: Api) {
  return parseDemands(await api.request<unknown>(path));
}
export async function createDemand(
  api: Api,
  service: string,
  city: string,
  consent: boolean,
  notify: boolean,
) {
  const r = object(
    await api.request<unknown>(
      path,
      "POST",
      prepareDemand(service, city, consent, notify),
    ),
  );
  if (!resourceId(r.id) || r.status !== "PENDING")
    throw new Error("Invalid demand receipt");
  return r.id;
}
export async function stopDemand(api: Api, id: string, remove = false) {
  if (!resourceId(id)) throw new Error("Invalid demand id");
  const r = object(
    await api.request<unknown>(
      path + "/" + id + (remove ? "/remove" : "/stop-auto-check"),
      "POST",
    ),
  );
  if (r.id !== id || (remove && r.removed !== true))
    throw new Error("Invalid withdrawal receipt");
}
export function parseDemandMatches(raw: unknown, id: string) {
  const r = object(raw);
  if (
    !resourceId(id) ||
    r.id !== id ||
    !["PENDING", "OPTIONS_AVAILABLE"].includes(String(r.status)) ||
    !Array.isArray(r.items) ||
    r.items.length > 10 ||
    (r.status === "PENDING") !== (r.items.length === 0)
  )
    throw new Error("Invalid demand result");
  const seen = new Set<string>();
  const items: ServiceMatch[] = r.items.map((v) => {
    const b = object(v);
    if (
      !resourceId(b.businessId) ||
      seen.has(b.businessId) ||
      !label(b.name, 500) ||
      typeof b.verified !== "boolean" ||
      !(b.city === null || label(b.city, 500)) ||
      !Array.isArray(b.services) ||
      !b.services.length ||
      b.services.length > 10
    )
      throw new Error("Invalid business");
    seen.add(b.businessId);
    const ids = new Set<string>();
    const services = b.services.map((v) => {
      const s = object(v);
      if (
        !resourceId(s.id) ||
        ids.has(s.id) ||
        !label(s.name, 500) ||
        typeof s.price !== "string" ||
        !/^\d{1,10}(?:\.\d{1,2})?$/.test(s.price) ||
        typeof s.currency !== "string" ||
        !/^[A-Z]{3}$/.test(s.currency) ||
        typeof s.durationMinutes !== "number" ||
        !Number.isInteger(s.durationMinutes) ||
        s.durationMinutes < 1 ||
        s.durationMinutes > 1440
      )
        throw new Error("Invalid service");
      ids.add(s.id);
      return {
        id: s.id,
        name: s.name,
        price: s.price,
        currency: s.currency,
        durationMinutes: s.durationMinutes,
      };
    });
    return {
      businessId: b.businessId,
      name: b.name,
      city: b.city,
      verified: b.verified,
      services,
    };
  });
  return items;
}
export async function checkDemand(api: Api, id: string) {
  if (!resourceId(id)) throw new Error("Invalid demand id");
  return parseDemandMatches(
    await api.request<unknown>(path + "/" + id + "/check", "POST"),
    id,
  );
}
export { readMatchPublication };
