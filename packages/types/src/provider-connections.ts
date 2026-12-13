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

export type ConnectionProvider =
  | "GOOGLE"
  | "META"
  | "META_ADS_WRITE"
  | "YOUTUBE"
  | "TIKTOK"
  | "TIKTOK_DIRECT"
  | "GOOGLE_CALENDAR"
  | "GOOGLE_CALENDAR_EVENTS"
  | "GOOGLE_ANALYTICS"
  | "GOOGLE_ADS";

export async function readProviderConnection(
  api: Api,
  businessId: string,
  provider: ConnectionProvider,
) {
  const result = object(await api.request<unknown>(path(businessId)));
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.connections) ||
    result.connections.length > 10
  )
    throw new Error("Invalid provider connection scope");
  const matching = result.connections
    .map(object)
    .filter((row) => row.provider === provider);
  const status = matching[0]?.status;
  if (
    matching.length !== 1 ||
    typeof status !== "string" ||
    !Object.hasOwn(googleConnectionLabels, status)
  )
    throw new Error("Invalid provider connection status");
  return status as keyof typeof googleConnectionLabels;
}

export async function authorizeProviderConnection(
  api: Api,
  businessId: string,
  provider: ConnectionProvider,
) {
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/" + provider + "/authorize",
      "POST",
    ),
  );
  if (
    typeof result.authorizationUrl !== "string" ||
    result.authorizationUrl.length > 4096
  )
    throw new Error("Invalid provider authorization URL");
  const url = new URL(result.authorizationUrl);
  const valid =
    provider === "META" || provider === "META_ADS_WRITE"
      ? url.origin === "https://www.facebook.com" &&
        /^\/v[0-9]+\.[0-9]+\/dialog\/oauth$/.test(url.pathname)
      : url.origin === "https://accounts.google.com" &&
        url.pathname === "/o/oauth2/v2/auth";
  const allowed =
    provider === "TIKTOK" || provider === "TIKTOK_DIRECT"
      ? url.origin === "https://www.tiktok.com" &&
        url.pathname === "/v2/auth/authorize/"
      : valid;
  if (!allowed || url.username || url.password || url.hash)
    throw new Error("Invalid provider authorization origin");
  return url.href;
}

export async function disconnectProviderConnection(
  api: Api,
  businessId: string,
  provider: ConnectionProvider,
) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/" + provider, "DELETE"),
  );
  if (result.disconnected !== true)
    throw new Error("Provider disconnection not confirmed");
}

export const readGoogleConnection = (api: Api, businessId: string) =>
  readProviderConnection(api, businessId, "GOOGLE");
export const authorizeGoogleConnection = (api: Api, businessId: string) =>
  authorizeProviderConnection(api, businessId, "GOOGLE");
export const disconnectGoogleConnection = (api: Api, businessId: string) =>
  disconnectProviderConnection(api, businessId, "GOOGLE");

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

export async function readMetaPages(
  api: Api,
  businessId: string,
  cursor?: string,
) {
  const query = cursor ? "?" + new URLSearchParams({ cursor }) : "";
  const result = object(
    await api.request<unknown>(path(businessId) + "/meta/pages" + query),
  );
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 100 ||
    !(
      result.nextCursor === null ||
      (typeof result.nextCursor === "string" &&
        result.nextCursor.length > 0 &&
        result.nextCursor.length <= 512)
    )
  )
    throw new Error("Invalid Meta page inventory");
  const seen = new Set<string>();
  const items = result.items.map((value) => {
    const item = object(value);
    if (
      !remoteId(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 500 ||
      typeof item.canPublish !== "boolean" ||
      !(item.instagramId === null || remoteId(item.instagramId))
    )
      throw new Error("Invalid Meta page");
    seen.add(item.id);
    return {
      id: item.id,
      name: item.name,
      canPublish: item.canPublish,
      instagramId: item.instagramId,
    };
  });
  return { items, nextCursor: result.nextCursor };
}

export async function publishApprovedMetaPost(
  api: Api,
  businessId: string,
  pageId: string,
  draft: Pick<
    GooglePostDraft,
    "serviceId" | "summary" | "campaignReference" | "professionalId"
  >,
  idempotencyKey: string,
) {
  if (
    !remoteId(pageId) ||
    !resourceId(draft.serviceId) ||
    !draft.summary.trim() ||
    draft.summary.length > 1500 ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)
  )
    throw new Error("Invalid Facebook post draft");
  const result = object(
    await api.request<unknown>(path(businessId) + "/meta/publish", "POST", {
      pageId,
      ...draft,
      approved: true,
      idempotencyKey,
    }),
  );
  if (
    result.businessId !== businessId ||
    result.pageId !== pageId ||
    typeof result.postId !== "string" ||
    !result.postId.startsWith(pageId + "_") ||
    !/^[0-9]+_[0-9]+$/.test(result.postId)
  )
    throw new Error("Provider publish receipt not verified");
  return result.postId;
}

export async function readYoutubeInventory(
  api: Api,
  businessId: string,
  channelId?: string,
  cursor?: string,
) {
  const channelPattern = /^UC[A-Za-z0-9_-]{22}$/;
  if (channelId !== undefined && !channelPattern.test(channelId))
    throw new Error("Invalid YouTube channel");
  const query = cursor ? "?" + new URLSearchParams({ pageToken: cursor }) : "";
  const route =
    path(businessId) +
    "/youtube/channels" +
    (channelId ? "/" + channelId + "/videos" : "") +
    query;
  const result = object(await api.request<unknown>(route));
  if (
    result.businessId !== businessId ||
    (channelId !== undefined && result.channelId !== channelId) ||
    !Array.isArray(result.items) ||
    result.items.length > 100 ||
    !(
      result.nextPageToken === null ||
      (typeof result.nextPageToken === "string" &&
        result.nextPageToken.length <= 2048)
    )
  )
    throw new Error("Invalid YouTube inventory");
  const pattern = channelId ? /^[A-Za-z0-9_-]{11}$/ : channelPattern;
  const seen = new Set<string>();
  const items = result.items.map((value) => {
    const item = object(value);
    if (
      typeof item.id !== "string" ||
      !pattern.test(item.id) ||
      seen.has(item.id) ||
      typeof item.title !== "string" ||
      !item.title.trim() ||
      item.title.length > 500
    )
      throw new Error("Invalid YouTube item");
    seen.add(item.id);
    return { id: item.id, title: item.title };
  });
  return { items, nextPageToken: result.nextPageToken };
}

export async function readTiktokProfile(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/tiktok/profile"),
  );
  const profile = object(result.profile);
  if (
    result.businessId !== businessId ||
    typeof profile.displayName !== "string" ||
    !profile.displayName.trim() ||
    profile.displayName.length > 500
  )
    throw new Error("Invalid TikTok profile");
  return profile.displayName;
}

export async function readTiktokVideos(
  api: Api,
  businessId: string,
  cursor?: string,
) {
  if (cursor !== undefined && !/^\d{1,16}$/.test(cursor))
    throw new Error("Invalid TikTok cursor");
  const query = cursor ? "?" + new URLSearchParams({ pageToken: cursor }) : "";
  const result = object(
    await api.request<unknown>(path(businessId) + "/tiktok/videos" + query),
  );
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 100 ||
    !(
      result.nextPageToken === null ||
      (typeof result.nextPageToken === "string" &&
        /^\d{1,16}$/.test(result.nextPageToken))
    )
  )
    throw new Error("Invalid TikTok inventory");
  const seen = new Set<string>();
  const items = result.items.map((value) => {
    const item = object(value);
    if (
      !remoteId(item.id) ||
      seen.has(item.id) ||
      typeof item.title !== "string" ||
      !item.title.trim() ||
      item.title.length > 500
    )
      throw new Error("Invalid TikTok video");
    seen.add(item.id);
    return { id: item.id, title: item.title };
  });
  return { items, nextPageToken: result.nextPageToken };
}

export async function readWhatsappAccount(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/whatsapp/account"),
  );
  const account = object(result.account);
  if (
    result.businessId !== businessId ||
    !remoteId(account.id) ||
    typeof account.name !== "string" ||
    !account.name.trim() ||
    account.name.length > 500
  )
    throw new Error("Invalid WhatsApp business account");
  return { id: account.id, name: account.name };
}

const metaAdAccount = /^[0-9]{1,32}$/;

export async function readMetaAdAccounts(
  api: Api,
  businessId: string,
  cursor?: string,
) {
  const query = cursor ? "?" + new URLSearchParams({ cursor }) : "";
  const result = object(
    await api.request<unknown>(path(businessId) + "/meta/ad-accounts" + query),
  );
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 100 ||
    !(
      result.nextCursor === null ||
      (typeof result.nextCursor === "string" &&
        result.nextCursor.length > 0 &&
        result.nextCursor.length <= 512)
    )
  )
    throw new Error("Invalid Meta ad account inventory");
  const seen = new Set<string>();
  const items = result.items.map((value) => {
    const item = object(value);
    if (
      typeof item.id !== "string" ||
      !metaAdAccount.test(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 500 ||
      typeof item.currency !== "string" ||
      !/^[A-Z]{3}$/.test(item.currency)
    )
      throw new Error("Invalid Meta ad account");
    seen.add(item.id);
    return { id: item.id, name: item.name, currency: item.currency };
  });
  return { items, nextCursor: result.nextCursor };
}

export async function readMetaAdInsights(
  api: Api,
  businessId: string,
  account: { id: string; currency: string },
) {
  if (!metaAdAccount.test(account.id))
    throw new Error("Invalid Meta ad account");
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/meta/ad-accounts/" + account.id + "/insights",
    ),
  );
  if (
    result.businessId !== businessId ||
    result.accountId !== account.id ||
    result.window !== "LAST_7_DAYS"
  )
    throw new Error("Invalid Meta ads insight scope");
  if (result.metrics === null) return null;
  const row = object(result.metrics);
  const decimal = (value: unknown): value is string =>
    typeof value === "string" && /^[0-9]{1,24}(?:\.[0-9]{1,8})?$/.test(value);
  const count = (value: unknown): value is string =>
    typeof value === "string" && /^[0-9]{1,24}$/.test(value);
  const date = (value: unknown): value is string =>
    typeof value === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);
  if (
    row.currency !== account.currency ||
    !decimal(row.spend) ||
    !count(row.impressions) ||
    !count(row.clicks) ||
    !date(row.startDate) ||
    !date(row.endDate) ||
    row.startDate > row.endDate
  )
    throw new Error("Invalid Meta ads insight metrics");
  return {
    currency: account.currency,
    spend: row.spend,
    impressions: row.impressions,
    clicks: row.clicks,
    startDate: row.startDate,
    endDate: row.endDate,
  };
}

export async function readGoogleCalendarList(
  api: Api,
  businessId: string,
  cursor?: string,
) {
  const query = cursor ? "?" + new URLSearchParams({ pageToken: cursor }) : "";
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google-calendar/calendars" + query,
    ),
  );
  const nextPageToken = row.nextPageToken;
  if (
    row.businessId !== businessId ||
    !Array.isArray(row.items) ||
    row.items.length > 25 ||
    !(
      nextPageToken === null ||
      (typeof nextPageToken === "string" &&
        nextPageToken.length > 0 &&
        nextPageToken.length <= 1024 &&
        nextPageToken !== cursor)
    )
  )
    throw new Error("Invalid Google Calendar inventory");
  const ids = new Set<string>();
  const items = row.items.map((input) => {
    const item = object(input);
    if (
      typeof item.id !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.id) ||
      ids.has(item.id) ||
      typeof item.summary !== "string" ||
      !item.summary.trim() ||
      item.summary.length > 500 ||
      typeof item.primary !== "boolean"
    )
      throw new Error("Invalid Google Calendar item");
    ids.add(item.id);
    return { id: item.id, summary: item.summary, primary: item.primary };
  });
  return { items, nextPageToken };
}

export async function readInstagramDraft(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/meta/instagram/draft"),
  );
  if (
    result.businessId !== businessId ||
    typeof result.imageUrl !== "string" ||
    result.imageUrl.length > 2048
  )
    throw new Error("Invalid Instagram draft");
  const url = new URL(result.imageUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    throw new Error("Invalid Instagram asset");
  return result.imageUrl;
}

export async function readInstagramReelDraft(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/meta/instagram/reels/draft",
    ),
  );
  if (
    result.businessId !== businessId ||
    typeof result.videoUrl !== "string" ||
    result.videoUrl.length > 2048
  )
    throw new Error("Invalid Instagram Reel draft");
  const url = new URL(result.videoUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/\.(?:mp4|mov)$/i.test(url.pathname)
  )
    throw new Error("Invalid Instagram Reel asset");
  return url.href;
}

export async function publishApprovedInstagramPost(
  api: Api,
  businessId: string,
  pageId: string,
  instagramId: string,
  assetUrl: string,
  draft: Pick<GooglePostDraft, "serviceId" | "summary" | "professionalId">,
  idempotencyKey: string,
  reel = false,
) {
  if (
    !remoteId(pageId) ||
    !remoteId(instagramId) ||
    !resourceId(draft.serviceId) ||
    !draft.summary.trim() ||
    draft.summary.length > 1500 ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)
  )
    throw new Error("Invalid Instagram post draft");
  const result = object(
    await api.request<unknown>(
      path(businessId) +
        (reel ? "/meta/instagram/reels/publish" : "/meta/instagram/publish"),
      "POST",
      {
        pageId,
        instagramId,
        ...(reel ? { videoUrl: assetUrl } : { imageUrl: assetUrl }),
        serviceId: draft.serviceId,
        summary: draft.summary,
        ...(draft.professionalId
          ? { professionalId: draft.professionalId }
          : {}),
        approved: true,
        idempotencyKey,
      },
    ),
  );
  if (
    result.businessId !== businessId ||
    result.pageId !== pageId ||
    result.instagramId !== instagramId
  )
    throw new Error("Instagram publication scope mismatch");
  if (result.state === "PROCESSING") return "PROCESSING";
  if (result.state === "PUBLISHED" && remoteId(result.postId))
    return "ACCEPTED";
  throw new Error("Instagram publication receipt mismatch");
}

export async function sendWhatsappBookingReminder(
  api: Api,
  businessId: string,
  appointmentId: string,
) {
  if (!resourceId(appointmentId)) throw new Error("Invalid appointment scope");
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/whatsapp/booking-reminder",
      "POST",
      { appointmentId, approved: true },
    ),
  );
  if (
    result.businessId !== businessId ||
    result.appointmentId !== appointmentId ||
    typeof result.messageId !== "string" ||
    !/^wamid\.[A-Za-z0-9._+/=-]{1,192}$/.test(result.messageId) ||
    (result.status !== "ACCEPTED" && result.status !== "HELD")
  )
    throw new Error("Invalid WhatsApp reminder receipt");
  return result.status;
}

export const youtubePrivacyValues = ["private", "unlisted", "public"] as const;
export type YoutubePrivacy = (typeof youtubePrivacyValues)[number];
export const youtubePrivacyLabels: Record<YoutubePrivacy, string> = {
  private: "Özel",
  unlisted: "Liste dışı",
  public: "Herkese açık",
};
export function isYoutubePrivacy(value: unknown): value is YoutubePrivacy {
  return youtubePrivacyValues.some((privacy) => privacy === value);
}
export const youtubeUploadLabels = {
  UPLOAD_ACCEPTED: "YouTube yüklemeyi kabul etti.",
  UPLOADED: "Video YouTube’a yüklendi, işleme durumu bekleniyor.",
  PROCESSING: "YouTube videoyu işliyor.",
  PRIVATE_READY: "YouTube özel videonun işlendiğini doğruladı.",
  PUBLISHED:
    "YouTube videonun işlendiğini ve onaylanan görünürlükte olduğunu doğruladı.",
  FAILED: "YouTube yükleme veya işleme hatası bildirdi.",
  VISIBILITY_CHANGED:
    "YouTube görünürlüğü onaylanan seçimle eşleşmiyor. YouTube Studio’yu kontrol edin.",
} as const;
export type YoutubeUploadState = keyof typeof youtubeUploadLabels;
export type YoutubeUploadStatus = {
  videoId: string;
  privacy: YoutubePrivacy;
  state: YoutubeUploadState;
};

export async function readYoutubeUploadDraft(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/youtube/draft"),
  );
  if (
    result.businessId !== businessId ||
    typeof result.videoUrl !== "string" ||
    result.videoUrl.length > 2048 ||
    typeof result.assetSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(result.assetSha256)
  )
    throw new Error("Invalid YouTube upload draft");
  const url = new URL(result.videoUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    throw new Error("Invalid YouTube upload asset");
  if (
    result.auditedChannel !== undefined &&
    (typeof result.auditedChannel !== "string" ||
      !/^UC[A-Za-z0-9_-]{22}$/.test(result.auditedChannel))
  )
    throw new Error("Invalid YouTube audited channel");
  return {
    videoUrl: result.videoUrl,
    assetSha256: result.assetSha256,
    auditedChannel: result.auditedChannel,
  };
}

type YoutubeUploadDraft = {
  serviceId: string;
  summary: string;
  title: string;
  videoUrl: string;
  assetSha256: string;
  professionalId?: string;
  campaignReference?: string;
};

async function submitYoutubeUpload(
  api: Api,
  businessId: string,
  channelId: string,
  draft: YoutubeUploadDraft,
  idempotencyKey: string,
  privacy: YoutubePrivacy,
) {
  if (
    !isYoutubePrivacy(privacy) ||
    !/^UC[A-Za-z0-9_-]{22}$/.test(channelId) ||
    !resourceId(draft.serviceId) ||
    !draft.title.trim() ||
    draft.title.length > 100 ||
    !draft.summary.trim() ||
    draft.summary.length > 1500 ||
    !/^[a-f0-9]{64}$/.test(draft.assetSha256) ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)
  )
    throw new Error("Invalid YouTube upload");
  const result = object(
    await api.request<unknown>(path(businessId) + "/youtube/publish", "POST", {
      ...draft,
      channelId,
      approved: true,
      ...(privacy === "private" ? {} : { privacy }),
      idempotencyKey,
    }),
  );
  if (
    result.businessId !== businessId ||
    result.channelId !== channelId ||
    (result.state === "PRIVATE_UPLOAD_ACCEPTED"
      ? privacy !== "private"
      : (result.state !== "UPLOAD_ACCEPTED" &&
          result.state !== "VISIBILITY_CHANGED") ||
        result.privacy !== privacy) ||
    typeof result.videoId !== "string" ||
    !/^[A-Za-z0-9_-]{11}$/.test(result.videoId)
  )
    throw new Error("YouTube upload receipt mismatch");
  return {
    videoId: result.videoId,
    privacy,
    state:
      result.state === "VISIBILITY_CHANGED"
        ? "VISIBILITY_CHANGED"
        : "UPLOAD_ACCEPTED",
  } satisfies YoutubeUploadStatus;
}

export async function uploadApprovedYoutubeVideo(
  api: Api,
  businessId: string,
  channelId: string,
  draft: YoutubeUploadDraft,
  idempotencyKey: string,
) {
  const result = await submitYoutubeUpload(
    api,
    businessId,
    channelId,
    draft,
    idempotencyKey,
    "private",
  );
  if (result.state !== "UPLOAD_ACCEPTED")
    throw new Error("YouTube upload receipt mismatch");
  return result.videoId;
}

export const publishYoutubeVideo = submitYoutubeUpload;

export async function readYoutubeUploadStatus(
  api: Api,
  businessId: string,
  key: string,
  channelId: string,
  receipt: YoutubeUploadStatus,
): Promise<YoutubeUploadStatus> {
  if (
    !/^[A-Za-z0-9._:-]{8,128}$/.test(key) ||
    !/^UC[A-Za-z0-9_-]{22}$/.test(channelId)
  )
    throw new Error("Invalid YouTube upload status request");
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/youtube/uploads/" + encodeURIComponent(key),
    ),
  );
  if (
    result.businessId !== businessId ||
    result.channelId !== channelId ||
    result.videoId !== receipt.videoId ||
    result.privacy !== receipt.privacy ||
    typeof result.state !== "string" ||
    !Object.hasOwn(youtubeUploadLabels, result.state)
  )
    throw new Error("YouTube upload status mismatch");
  return { ...receipt, state: result.state as YoutubeUploadState };
}

export async function readTiktokInboxDraft(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/tiktok/inbox/draft"),
  );
  if (
    result.businessId !== businessId ||
    typeof result.videoUrl !== "string" ||
    result.videoUrl.length > 2048 ||
    typeof result.displayName !== "string" ||
    !result.displayName.trim() ||
    result.displayName.length > 500
  )
    throw new Error("Invalid TikTok inbox draft");
  const url = new URL(result.videoUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid TikTok pilot video");
  return { videoUrl: result.videoUrl, displayName: result.displayName };
}
export async function uploadApprovedTiktokDraft(
  api: Api,
  businessId: string,
  videoUrl: string,
  idempotencyKey: string,
) {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))
    throw new Error("Invalid TikTok request");
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/tiktok/inbox/upload",
      "POST",
      {
        videoUrl,
        approved: true,
        idempotencyKey,
      },
    ),
  );
  if (
    result.businessId !== businessId ||
    result.state !== "INBOX_UPLOAD_ACCEPTED" ||
    typeof result.publishId !== "string" ||
    !/^[A-Za-z0-9_~.-]{1,64}$/.test(result.publishId)
  )
    throw new Error("TikTok inbox receipt mismatch");
  return result.publishId;
}

export async function readGoogleAnalyticsReport(api: Api, businessId: string) {
  const row = object(
    await api.request<unknown>(path(businessId) + "/google-analytics/report"),
  );
  if (row.businessId !== businessId || row.days !== 30)
    throw new Error("Invalid Google Analytics report");
  if (row.totals === null) return null;
  const totals = object(row.totals);
  function count(value: unknown) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
      throw new Error("Invalid Google Analytics metric");
    return value;
  }
  return {
    activeUsers: count(totals.activeUsers),
    sessions: count(totals.sessions),
    screenPageViews: count(totals.screenPageViews),
  };
}

export type GoogleReview = {
  id: string;
  starRating: number;
  comment: string | null;
  replied: boolean;
};

const googleReviewId = /^[A-Za-z0-9_-]{1,200}$/;

function googleLocationScope(
  businessId: string,
  accountId: string,
  locationId: string,
) {
  if (!/^\d{1,32}$/.test(accountId) || !/^\d{1,32}$/.test(locationId))
    throw new Error("Invalid Google review location");
  return { businessId, accountId, locationId };
}

export async function readGoogleReviews(
  api: Api,
  businessId: string,
  accountId: string,
  locationId: string,
  cursor?: string,
) {
  googleLocationScope(businessId, accountId, locationId);
  const query = new URLSearchParams({ accountId, locationId });
  if (cursor) query.set("pageToken", cursor);
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google/reviews?" + query.toString(),
    ),
  );
  if (
    row.businessId !== businessId ||
    row.accountId !== accountId ||
    row.locationId !== locationId ||
    !Array.isArray(row.items) ||
    row.items.length > 25 ||
    !(
      row.nextPageToken === null ||
      (typeof row.nextPageToken === "string" &&
        row.nextPageToken.length > 0 &&
        row.nextPageToken.length <= 1024 &&
        row.nextPageToken !== cursor)
    )
  )
    throw new Error("Invalid Google review page");
  const items = row.items.map((value): GoogleReview => {
    const item = object(value);
    if (
      typeof item.id !== "string" ||
      !googleReviewId.test(item.id) ||
      typeof item.starRating !== "number" ||
      !Number.isInteger(item.starRating) ||
      item.starRating < 1 ||
      item.starRating > 5 ||
      !(
        item.comment === null ||
        (typeof item.comment === "string" && item.comment.length <= 4096)
      ) ||
      typeof item.replied !== "boolean"
    )
      throw new Error("Invalid Google review");
    return {
      id: item.id,
      starRating: item.starRating,
      comment: item.comment,
      replied: item.replied,
    };
  });
  return { items, nextPageToken: row.nextPageToken };
}

export async function createGoogleReviewReplyDraft(
  api: Api,
  businessId: string,
  accountId: string,
  locationId: string,
  reviewId: string,
) {
  googleLocationScope(businessId, accountId, locationId);
  if (!googleReviewId.test(reviewId)) throw new Error("Invalid Google review");
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google/reviews/reply-draft",
      "POST",
      { accountId, locationId, reviewId },
    ),
  );
  if (
    row.businessId !== businessId ||
    row.accountId !== accountId ||
    row.locationId !== locationId ||
    row.reviewId !== reviewId ||
    row.state !== "LOCAL_DRAFT" ||
    typeof row.text !== "string" ||
    !row.text.trim() ||
    row.text.length > 4096
  )
    throw new Error("Invalid Google review draft");
  return row.text;
}

export async function readGooglePhotos(
  api: Api,
  businessId: string,
  accountId: string,
  locationId: string,
  cursor?: string,
) {
  googleLocationScope(businessId, accountId, locationId);
  const query = new URLSearchParams({ accountId, locationId });
  if (cursor) query.set("pageToken", cursor);
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google/photos?" + query.toString(),
    ),
  );
  if (
    row.businessId !== businessId ||
    row.accountId !== accountId ||
    row.locationId !== locationId ||
    !Array.isArray(row.items) ||
    row.items.length > 25 ||
    !(
      row.nextPageToken === null ||
      (typeof row.nextPageToken === "string" &&
        row.nextPageToken.length > 0 &&
        row.nextPageToken.length <= 1024 &&
        row.nextPageToken !== cursor)
    )
  )
    throw new Error("Invalid Google photo page");
  const items = row.items.map((value) => {
    const item = object(value);
    if (
      typeof item.id !== "string" ||
      !/^[A-Za-z0-9_=-]{1,512}$/.test(item.id) ||
      !(
        item.category === null ||
        (typeof item.category === "string" &&
          /^[A-Z_]{1,32}$/.test(item.category))
      )
    )
      throw new Error("Invalid Google photo");
    return { id: item.id, category: item.category };
  });
  return { items, nextPageToken: row.nextPageToken };
}

const googlePhotoCategoryLabels: Record<string, string> = {
  COVER: "Kapak",
  PROFILE: "Profil",
  LOGO: "Logo",
  EXTERIOR: "Dış mekân",
  INTERIOR: "İç mekân",
  TEAM: "Ekip",
  AT_WORK: "İş başında",
  FOOD_AND_DRINK: "Yiyecek ve içecek",
  MENU: "Menü",
  PRODUCT: "Ürün",
  ROOMS: "Odalar",
  COMMON_AREA: "Ortak alan",
};

export function googlePhotoCategoryLabel(category: string | null) {
  return category
    ? (googlePhotoCategoryLabels[category] ?? "Diğer fotoğraf")
    : "Fotoğraf";
}

export async function readGoogleBookingEligibility(
  api: Api,
  businessId: string,
  accountId: string,
  locationId: string,
) {
  const query = new URLSearchParams({ accountId, locationId });
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google/booking-eligibility?" + query,
    ),
  );
  if (
    row.businessId !== businessId ||
    row.accountId !== accountId ||
    row.locationId !== locationId ||
    typeof row.appointment !== "boolean" ||
    typeof row.onlineAppointment !== "boolean"
  )
    throw new Error("Invalid Google booking eligibility");
  return {
    appointment: row.appointment,
    onlineAppointment: row.onlineAppointment,
    appointmentLinkPilotEnabled: row.appointmentLinkPilotEnabled === true,
  };
}

export async function readGoogleAdAccounts(api: Api, businessId: string) {
  const result = object(
    await api.request<unknown>(path(businessId) + "/google-ads/accounts"),
  );
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 500
  )
    throw new Error("Invalid Google Ads account scope");
  const seen = new Set<string>();
  return result.items.map((item) => {
    const { id } = object(item);
    if (typeof id !== "string" || !/^[0-9]{10}$/.test(id) || seen.has(id))
      throw new Error("Invalid Google Ads account");
    seen.add(id);
    return { id };
  });
}

export const whatsappDeliveryLabels = {
  SENT: "WhatsApp gönderildi olarak bildirdi.",
  FAILED: "WhatsApp teslimatın başarısız olduğunu bildirdi.",
  DELIVERED: "WhatsApp teslimatı doğruladı.",
  READ: "WhatsApp iletinin okunduğunu bildirdi.",
} as const;

export async function readWhatsappReminderDelivery(
  api: Api,
  businessId: string,
  appointmentId: string,
) {
  if (!resourceId(appointmentId)) throw new Error("Invalid appointment scope");
  const response = await api.request<unknown>(
    path(businessId) +
      "/whatsapp/booking-reminder/" +
      appointmentId +
      "/delivery",
  );
  if (response === null) return null;
  const row = object(response);
  const status = row.status;
  const delivery = row.deliveryStatus;
  if (
    row.businessId !== businessId ||
    row.appointmentId !== appointmentId ||
    (status !== "ACCEPTED" && status !== "HELD") ||
    (delivery === null
      ? row.deliveryUpdatedAt !== null
      : typeof delivery !== "string" ||
        !Object.hasOwn(whatsappDeliveryLabels, delivery) ||
        typeof row.deliveryUpdatedAt !== "string" ||
        !Number.isFinite(Date.parse(row.deliveryUpdatedAt)))
  )
    throw new Error("Invalid WhatsApp delivery receipt");
  return {
    status: status as "ACCEPTED" | "HELD",
    delivery: delivery as keyof typeof whatsappDeliveryLabels | null,
  };
}

export async function createGoogleAppointmentLink(
  api: Api,
  businessId: string,
  accountId: string,
  locationId: string,
  serviceId: string,
  idempotencyKey: string,
) {
  if (
    !remoteId(accountId) ||
    !remoteId(locationId) ||
    !resourceId(serviceId) ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)
  )
    throw new Error("Invalid Google appointment link approval");
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google/appointment-link",
      "POST",
      {
        accountId,
        locationId,
        serviceId,
        idempotencyKey,
        approved: true,
      },
    ),
  );
  if (
    row.businessId !== businessId ||
    row.accountId !== accountId ||
    row.locationId !== locationId ||
    row.serviceId !== serviceId ||
    row.state !== "CREATED" ||
    typeof row.linkId !== "string" ||
    !/^[A-Za-z0-9_-]{1,200}$/.test(row.linkId)
  )
    throw new Error("Invalid Google appointment link receipt");
  return { linkId: row.linkId };
}

function googleCalendarCandidate(input: unknown) {
  const row = object(input);
  if (
    !resourceId(row.appointmentId) ||
    typeof row.startsAt !== "string" ||
    typeof row.endsAt !== "string" ||
    !Number.isFinite(Date.parse(row.startsAt)) ||
    !Number.isFinite(Date.parse(row.endsAt)) ||
    Date.parse(row.startsAt) >= Date.parse(row.endsAt) ||
    typeof row.fingerprint !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.fingerprint)
  )
    throw new Error("Invalid Google Calendar event candidate");
  return {
    appointmentId: row.appointmentId,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    fingerprint: row.fingerprint,
  };
}

export type GoogleCalendarCandidate = ReturnType<
  typeof googleCalendarCandidate
>;

export async function readGoogleCalendarCandidates(
  api: Api,
  businessId: string,
) {
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google-calendar/events/candidates",
    ),
  );
  if (
    row.businessId !== businessId ||
    !Array.isArray(row.items) ||
    row.items.length > 20
  )
    throw new Error("Invalid Google Calendar event candidate scope");
  return row.items.map(googleCalendarCandidate);
}

export async function createGoogleCalendarEvent(
  api: Api,
  businessId: string,
  input: GoogleCalendarCandidate,
) {
  const { appointmentId, fingerprint } = googleCalendarCandidate(input);
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google-calendar/events",
      "POST",
      {
        appointmentId,
        fingerprint,
        approved: true,
      },
    ),
  );
  if (
    row.businessId !== businessId ||
    row.appointmentId !== appointmentId ||
    row.state !== "VERIFIED"
  )
    throw new Error("Invalid Google Calendar event receipt");
}

export type GoogleCalendarReconciliationCandidate = GoogleCalendarCandidate & {
  status: "CONFIRMED" | "CANCELLED";
};

export async function readGoogleCalendarReconciliationCandidates(
  api: Api,
  businessId: string,
) {
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google-calendar/events/reconciliation-candidates",
    ),
  );
  if (
    row.businessId !== businessId ||
    typeof row.enabled !== "boolean" ||
    !Array.isArray(row.items) ||
    row.items.length > 20 ||
    (!row.enabled && row.items.length !== 0)
  )
    throw new Error("Invalid Google Calendar reconciliation scope");
  const items = row.items.map(
    (input): GoogleCalendarReconciliationCandidate => {
      const status = object(input).status;
      if (status !== "CONFIRMED" && status !== "CANCELLED")
        throw new Error("Invalid Google Calendar reconciliation status");
      return { ...googleCalendarCandidate(input), status };
    },
  );
  return { enabled: row.enabled, items };
}

export async function reconcileGoogleCalendarEvent(
  api: Api,
  businessId: string,
  input: GoogleCalendarReconciliationCandidate,
) {
  const { appointmentId, fingerprint } = googleCalendarCandidate(input);
  const row = object(
    await api.request<unknown>(
      path(businessId) + "/google-calendar/events/reconcile",
      "POST",
      { appointmentId, fingerprint, approved: true },
    ),
  );
  const state = row.state;
  if (
    row.businessId !== businessId ||
    row.appointmentId !== appointmentId ||
    (state === "CANCELLED"
      ? input.status !== "CANCELLED"
      : input.status !== "CONFIRMED" ||
        (state !== "UPDATED" && state !== "ALREADY_CURRENT"))
  )
    throw new Error("Invalid Google Calendar reconciliation receipt");
  return state as "CANCELLED" | "UPDATED" | "ALREADY_CURRENT";
}
