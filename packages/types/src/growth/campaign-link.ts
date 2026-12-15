import {
  createOrzellShareLink,
  parseOrzellShareLink,
  type OrzellShareTarget,
} from "../everywhere-link.js";
import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "../finance/financial-cash.js";
const tokenOk = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(v);
export const campaignConsentVersion = "CAMPAIGN_MEASUREMENT_V1" as const;
export function campaignShareLink(
  origin: string,
  target: OrzellShareTarget,
  token: string,
) {
  if (target.resultId || !tokenOk(token))
    throw new Error("Invalid campaign link");
  const url = new URL(createOrzellShareLink(origin, target));
  url.searchParams.set("campaign", token);
  return url.href;
}
export function parseCampaignLink(link: string, origin: string) {
  try {
    const url = new URL(link),
      tokens = url.searchParams.getAll("campaign");
    if (tokens.length > 1 || (tokens.length === 1 && !tokenOk(tokens[0])))
      return null;
    url.searchParams.delete("campaign");
    const target = parseOrzellShareLink(url.href, origin);
    if (!target || (tokens.length && target.resultId)) return null;
    return { target, token: tokens[0] ?? null };
  } catch {
    return null;
  }
}
export function campaignBookingFields(token: string | null, approved: boolean) {
  if (!approved) return {};
  if (!tokenOk(token)) throw new Error("Invalid campaign consent");
  return { campaignReference: token, campaignConsent: campaignConsentVersion };
}
type Api = Pick<MvpApiClient, "request">;
const path = (b: string) => {
  if (!resourceId(b)) throw new Error("Invalid campaign scope");
  return "/businesses/" + b + "/growth/campaign-links";
};
export async function readCampaignOptions(api: Api, b: string) {
  const r = object(await api.request<unknown>(path(b) + "/options"));
  if (r.businessId !== b || !Array.isArray(r.items) || r.items.length > 100)
    throw new Error("Campaign scope mismatch");
  const seen = new Set<string>();
  return r.items.map((v) => {
    const x = object(v);
    if (
      !resourceId(x.id) ||
      seen.has(x.id) ||
      typeof x.name !== "string" ||
      !x.name.trim() ||
      x.name.length > 500 ||
      !(
        x.endsAt === null ||
        (typeof x.endsAt === "string" && Number.isFinite(Date.parse(x.endsAt)))
      )
    )
      throw new Error("Invalid campaign");
    seen.add(x.id);
    return { id: x.id, name: x.name, endsAt: x.endsAt };
  });
}
export function campaignLinkExpiry(endsAt: string | null, now = Date.now()) {
  const end = endsAt === null ? Infinity : Date.parse(endsAt);
  if (!Number.isFinite(now) || Number.isNaN(end) || end <= now)
    throw new Error("Kampanya artık aktif değil.");
  return new Date(Math.min(now + 7 * 86_400_000, end)).toISOString();
}
export async function issueCampaignLink(
  api: Api,
  b: string,
  c: string,
  s: string,
  expiresAt: string,
  origin: string,
) {
  if (
    !resourceId(c) ||
    !resourceId(s) ||
    !Number.isFinite(Date.parse(expiresAt))
  )
    throw new Error("Invalid campaign selection");
  createOrzellShareLink(origin, { businessId: b, serviceId: s });
  const r = object(
    await api.request<unknown>(path(b) + "/issue", "POST", {
      campaignId: c,
      serviceId: s,
      expiresAt,
    }),
  );
  if (
    r.businessId !== b ||
    r.campaignId !== c ||
    r.serviceId !== s ||
    r.expiresAt !== expiresAt ||
    !tokenOk(r.token)
  )
    throw new Error("Campaign receipt mismatch");
  return {
    url: campaignShareLink(origin, { businessId: b, serviceId: s }, r.token),
    token: r.token,
    expiresAt,
  };
}
export async function revokeCampaignLink(api: Api, b: string, token: string) {
  if (!tokenOk(token)) throw new Error("Invalid token");
  const r = object(
    await api.request<unknown>(path(b) + "/revoke", "POST", { token }),
  );
  if (r.revoked !== true) throw new Error("Revocation not confirmed");
}
export async function withdrawCampaignMeasurement(
  api: Api,
  b: string,
  a: string,
  actorId: string,
) {
  if (!resourceId(a) || !resourceId(actorId))
    throw new Error("Invalid appointment scope");
  const r = object(
    await api.request<unknown>(
      path(b) + "/appointments/" + a + "/withdraw",
      "POST",
    ),
  );
  if (
    r.actorId !== actorId ||
    r.businessId !== b ||
    r.appointmentId !== a ||
    r.removed !== true
  )
    throw new Error("Withdrawal receipt mismatch");
}
export async function readCampaignSummary(api: Api, b: string) {
  const r = object(await api.request<unknown>(path(b) + "/summary"));
  if (
    r.businessId !== b ||
    r.metric !== "CONSENTED_BOOKING_LINKS" ||
    r.attributionStatus !== "NOT_VERIFIED" ||
    typeof r.linked !== "number" ||
    !Number.isSafeInteger(r.linked) ||
    r.linked < 0 ||
    typeof r.completed !== "number" ||
    !Number.isSafeInteger(r.completed) ||
    r.completed < 0 ||
    r.completed > r.linked ||
    (r.returning !== undefined &&
      (typeof r.returning !== "number" ||
        !Number.isSafeInteger(r.returning) ||
        r.returning < 0 ||
        r.returning > r.completed)) ||
    typeof r.since !== "string" ||
    typeof r.until !== "string" ||
    Date.parse(r.until) - Date.parse(r.since) !== 30 * 86400000
  )
    throw new Error("Invalid campaign summary");
  return {
    linked: r.linked,
    completed: r.completed,
    returning: r.returning ?? null,
    since: r.since,
    until: r.until,
    revenue: parseCampaignRevenue(r.revenue),
  };
}

function parseCampaignRevenue(value: unknown) {
  if (value == null) return null;
  const r = object(value);
  if (
    typeof r.truncated !== "boolean" ||
    !Array.isArray(r.items) ||
    r.items.length > 100 ||
    (r.truncated && r.items.length !== 100)
  )
    throw new Error("Invalid campaign revenue");
  const seen = new Set<string>();
  const minor = (value: unknown): value is string =>
    typeof value === "string" && /^(?:0|[1-9]\d{0,29})$/.test(value);
  const items = r.items.map((value) => {
    const row = object(value);
    const {
      campaignId,
      campaignName,
      currency,
      collectedMinor,
      refundedMinor,
      netMinor,
    } = row;
    if (
      !resourceId(campaignId) ||
      typeof campaignName !== "string" ||
      !campaignName.trim() ||
      campaignName.length > 500 ||
      typeof currency !== "string" ||
      !/^[A-Z]{3}$/.test(currency) ||
      !minor(collectedMinor) ||
      !minor(refundedMinor) ||
      !minor(netMinor) ||
      BigInt(collectedMinor) - BigInt(refundedMinor) !== BigInt(netMinor)
    )
      throw new Error("Invalid campaign revenue row");
    const key = `${campaignId}:${currency}`;
    if (seen.has(key)) throw new Error("Duplicate campaign revenue row");
    seen.add(key);
    return {
      campaignId,
      campaignName,
      currency,
      collectedMinor,
      refundedMinor,
      netMinor,
    };
  });
  return { items, truncated: r.truncated };
}
