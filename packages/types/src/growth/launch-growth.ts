import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "../finance/financial-cash.js";
type Api = Pick<MvpApiClient, "request">;
const base = "/growth/launch";
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const codeOk = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Z0-9]{6,32}$/.test(v);
export function parseInterest(raw: unknown, actor: string) {
  const r = object(raw);
  if (
    !resourceId(actor) ||
    r.actorId !== actor ||
    typeof r.registered !== "boolean" ||
    typeof r.joiningEnabled !== "boolean" ||
    (r.registered ? !date(r.registeredAt) : r.registeredAt !== null)
  )
    throw new Error("Invalid interest receipt");
  return {
    registered: r.registered,
    registeredAt: r.registeredAt as string | null,
    joiningEnabled: r.joiningEnabled,
  };
}
export async function readInterest(api: Api, actor: string) {
  return parseInterest(await api.request<unknown>(base + "/interest"), actor);
}
export async function setInterest(
  api: Api,
  actor: string,
  join: boolean,
  consent = false,
) {
  if (!resourceId(actor) || (join && !consent))
    throw new Error("Explicit consent required");
  const r = parseInterest(
    await api.request<unknown>(
      base + "/interest" + (join ? "" : "/withdraw"),
      "POST",
      join ? { consentVersion: "LAUNCH_INTEREST_V1" } : undefined,
    ),
    actor,
  );
  if (r.registered !== join) throw new Error("Interest receipt mismatch");
  return r;
}
export function parseCode(raw: unknown) {
  const r = object(raw);
  if (
    !codeOk(r.code) ||
    typeof r.businessName !== "string" ||
    !r.businessName.trim() ||
    r.businessName.length > 500 ||
    !(r.expiresAt === null || date(r.expiresAt))
  )
    throw new Error("Invalid referral");
  return { code: r.code, businessName: r.businessName, expiresAt: r.expiresAt };
}
export async function readOwnCodes(api: Api, actor: string) {
  const r = object(await api.request<unknown>(base + "/referrals"));
  if (
    !resourceId(actor) ||
    r.actorId !== actor ||
    !Array.isArray(r.items) ||
    r.items.length > 50
  )
    throw new Error("Referral scope mismatch");
  const rows = r.items.map(parseCode);
  if (new Set(rows.map((x) => x.code)).size !== rows.length)
    throw new Error("Duplicate referral");
  return rows;
}
export function parsePreview(raw: unknown, code: string) {
  const r = object(raw),
    item = parseCode(raw);
  if (item.code !== code || r.attribution !== "NOT_RECORDED")
    throw new Error("Referral preview mismatch");
  return item;
}
export function referralShareUrl(origin: string, code: string) {
  const u = new URL(origin);
  if (
    u.protocol !== "https:" ||
    u.pathname !== "/" ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !codeOk(code)
  )
    throw new Error("Invalid referral URL");
  return new URL("/r/" + code, u).href;
}
export function seoAllowed(flag: string | undefined, cleanPublicPage: boolean) {
  return flag === "true" && cleanPublicPage;
}
