import { parseCampaignLink } from "./growth/campaign-link.js";
import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";

type Api = Pick<MvpApiClient, "request">;
export const googleConnectionLabels = {
  UNCONFIGURED: "Pilot yapılandırması bekleniyor",
  DISCONNECTED: "Yetki kaydı yok",
  CONNECTED: "Yetki kaydı var",
} as const;

function path(businessId: string) {
  if (!resourceId(businessId)) throw new Error("Invalid business scope");
  return `/businesses/${businessId}/connectors`;
}

export async function readGoogleConnection(api: Api, businessId: string) {
  const result = object(await api.request<unknown>(path(businessId)));
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.connections) ||
    result.connections.length !== 1
  )
    throw new Error("Invalid provider connection scope");
  const row = object(result.connections[0]);
  const status = row.status;
  if (
    row.provider !== "GOOGLE" ||
    typeof status !== "string" ||
    !Object.hasOwn(googleConnectionLabels, status)
  )
    throw new Error("Invalid provider connection status");
  return status as keyof typeof googleConnectionLabels;
}

export async function authorizeGoogleConnection(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/GOOGLE/authorize", "POST"),
  );
  if (
    typeof result.authorizationUrl !== "string" ||
    result.authorizationUrl.length > 4096
  )
    throw new Error("Invalid Google authorization URL");
  const url = new URL(result.authorizationUrl);
  if (
    url.origin !== "https://accounts.google.com" ||
    url.pathname !== "/o/oauth2/v2/auth" ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error("Invalid Google authorization origin");
  return url.href;
}

export async function disconnectGoogleConnection(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/GOOGLE", "DELETE"),
  );
  if (result.disconnected !== true)
    throw new Error("Provider disconnection not confirmed");
}

type GoogleResource = { id: string; name: string };
type GooglePage = { items: GoogleResource[]; nextPageToken: string | null };

function remoteId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{1,32}$/.test(value);
}

function googlePage(
  raw: unknown,
  businessId: string,
  accountId?: string,
): GooglePage {
  const row = object(raw);
  if (
    row.businessId !== businessId ||
    (accountId !== undefined && row.accountId !== accountId) ||
    !Array.isArray(row.items) ||
    row.items.length > 100 ||
    !(
      row.nextPageToken === null ||
      (typeof row.nextPageToken === "string" &&
        row.nextPageToken.length > 0 &&
        row.nextPageToken.length <= 1024)
    )
  )
    throw new Error("Invalid Google inventory response");
  const seen = new Set<string>();
  const items = row.items.map((value) => {
    const item = object(value);
    if (
      !remoteId(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 500
    )
      throw new Error("Invalid Google inventory item");
    seen.add(item.id);
    return { id: item.id, name: item.name };
  });
  return { items, nextPageToken: row.nextPageToken };
}

export async function readGoogleAccounts(
  api: Api,
  businessId: string,
  cursor?: string,
) {
  const query = cursor ? "?" + new URLSearchParams({ pageToken: cursor }) : "";
  return googlePage(
    await api.request<unknown>(path(businessId) + "/google/accounts" + query),
    businessId,
  );
}

export async function readGoogleLocations(
  api: Api,
  businessId: string,
  accountId: string,
  cursor?: string,
) {
  if (!remoteId(accountId)) throw new Error("Invalid provider account");
  const query = new URLSearchParams({
    accountId,
    ...(cursor ? { pageToken: cursor } : {}),
  });
  return googlePage(
    await api.request<unknown>(path(businessId) + "/google/locations?" + query),
    businessId,
    accountId,
  );
}

export type GooglePostDraft = {
  accountId: string;
  locationId: string;
  serviceId: string;
  summary: string;
  campaignReference?: string;
  professionalId?: string;
};

export function googleCampaignFields(
  url: string,
  origin: string | undefined,
  businessId: string,
  serviceId: string,
) {
  if (!url.trim()) return {};
  const link = origin ? parseCampaignLink(url.trim(), origin) : null;
  if (
    !link?.token ||
    link.target.businessId !== businessId ||
    link.target.serviceId !== serviceId
  )
    throw new Error("Invalid campaign link for selected service");
  return {
    campaignReference: link.token,
    ...(link.target.professionalId
      ? { professionalId: link.target.professionalId }
      : {}),
  };
}

export async function publishApprovedGooglePost(
  api: Api,
  businessId: string,
  draft: GooglePostDraft,
  idempotencyKey: string,
) {
  const summary = draft.summary.trim();
  if (
    !remoteId(draft.accountId) ||
    !remoteId(draft.locationId) ||
    !resourceId(draft.serviceId) ||
    (draft.professionalId !== undefined && !resourceId(draft.professionalId)) ||
    (draft.campaignReference !== undefined &&
      !/^[A-Za-z0-9_-]{43}$/.test(draft.campaignReference)) ||
    !summary ||
    summary.length > 1500 ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)
  )
    throw new Error("Invalid Google post draft");
  const receipt = object(
    await api.request<unknown>(path(businessId) + "/google/publish", "POST", {
      accountId: draft.accountId,
      locationId: draft.locationId,
      serviceId: draft.serviceId,
      summary,
      ...(draft.campaignReference
        ? { campaignReference: draft.campaignReference }
        : {}),
      ...(draft.professionalId ? { professionalId: draft.professionalId } : {}),
      approved: true,
      idempotencyKey,
    }),
  );
  if (
    receipt.businessId !== businessId ||
    receipt.accountId !== draft.accountId ||
    receipt.locationId !== draft.locationId ||
    typeof receipt.postId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(receipt.postId) ||
    (receipt.state !== "LIVE" &&
      receipt.state !== "PROCESSING" &&
      receipt.state !== "REJECTED")
  )
    throw new Error("Provider publish receipt not verified");
  return receipt.state;
}
