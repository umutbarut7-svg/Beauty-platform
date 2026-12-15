import { tokenResponse } from "./oauth-response.js";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import { tiktokDirectAllowed } from "./tiktok-direct-config.js";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const SCOPE = "https://www.googleapis.com/auth/business.manage";
const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const SECRET = /^[\x21-\x7e]{1,8192}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export const oauthProviders = [
  "GOOGLE",
  "YOUTUBE",
  "META",
  "META_ADS_WRITE",
  "TIKTOK",
  "TIKTOK_DIRECT",
  "GOOGLE_ADS",
  "GOOGLE_CALENDAR",
  "GOOGLE_CALENDAR_EVENTS",
  "GOOGLE_ANALYTICS",
] as const;
export type OAuthProvider = (typeof oauthProviders)[number];
const clientIds: Record<OAuthProvider, RegExp> = {
  GOOGLE: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
  GOOGLE_ADS: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
  YOUTUBE: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
  GOOGLE_ANALYTICS: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
  GOOGLE_CALENDAR: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
  GOOGLE_CALENDAR_EVENTS: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
  META: /^[0-9]{1,32}$/,
  META_ADS_WRITE: /^[0-9]{1,32}$/,
  TIKTOK: /^[A-Za-z0-9_-]{1,128}$/,
  TIKTOK_DIRECT: /^[A-Za-z0-9_-]{1,128}$/,
};
export function oauthConfig(
  provider: OAuthProvider,
  env: NodeJS.ProcessEnv = process.env,
) {
  const prefix = `ORZELL_${provider}_OAUTH_`;
  const enabled = env[prefix + "ENABLED"];
  const clientId = env[prefix + "CLIENT_ID"];
  const clientSecret = env[prefix + "CLIENT_SECRET"];
  const redirectUri = env[prefix + "REDIRECT_URI"];
  const {
    ORZELL_CONNECTOR_KEYS: rawKeys,
    ORZELL_CONNECTOR_ACTIVE_KEY: activeKey,
  } = env;
  const graphVersion = env.ORZELL_META_GRAPH_VERSION;
  const scopes = {
    GOOGLE: [SCOPE],
    GOOGLE_ADS: ["https://www.googleapis.com/auth/adwords"],
    YOUTUBE: [
      "https://www.googleapis.com/auth/youtube.readonly",
      ...(env.ORZELL_YOUTUBE_PUBLISH_ENABLED === "true"
        ? ["https://www.googleapis.com/auth/youtube.upload"]
        : []),
    ],
    GOOGLE_ANALYTICS: ["https://www.googleapis.com/auth/analytics.readonly"],
    GOOGLE_CALENDAR: [
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
    ],
    GOOGLE_CALENDAR_EVENTS: [
      "https://www.googleapis.com/auth/calendar.events.owned",
    ],
    TIKTOK_DIRECT: ["user.info.basic", "video.publish"],
    TIKTOK: [
      "user.info.basic",
      "video.list",
      ...(env.ORZELL_TIKTOK_INBOX_UPLOAD_ENABLED === "true"
        ? ["video.upload"]
        : []),
    ],
    META_ADS_WRITE: ["ads_management"],
    META: [
      "pages_show_list",
      "pages_read_engagement",
      ...(env.ORZELL_META_ADS_SYNC_ENABLED === "true" ? ["ads_read"] : []),
      ...(env.ORZELL_META_PUBLISH_ENABLED === "true"
        ? ["pages_manage_posts"]
        : []),
      ...(env.ORZELL_META_INSTAGRAM_DISCOVERY_ENABLED === "true"
        ? [
            "instagram_basic",
            ...(env.ORZELL_META_INSTAGRAM_PUBLISH_ENABLED === "true"
              ? ["instagram_content_publish"]
              : []),
          ]
        : []),
    ],
  }[provider];
  if (
    enabled !== "true" ||
    !clientId ||
    !clientSecret ||
    !redirectUri ||
    !rawKeys ||
    !activeKey
  )
    return null;
  if (
    !clientIds[provider].test(clientId) ||
    (isMetaProvider(provider) &&
      (!graphVersion || !/^v[1-9][0-9]\.0$/.test(graphVersion))) ||
    !SECRET.test(clientSecret) ||
    !KEY_ID.test(activeKey)
  )
    return null;
  try {
    const redirect = new URL(redirectUri);
    if (
      redirect.protocol !== "https:" ||
      redirect.username ||
      redirect.password ||
      redirect.search ||
      redirect.hash ||
      !redirect.pathname.endsWith(
        `/connectors/oauth/${provider.toLowerCase()}/callback`,
      ) ||
      redirect.href !== redirectUri
    )
      return null;
    const raw: unknown = JSON.parse(rawKeys);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const keys = new Map<string, Buffer>();
    for (const [id, key] of Object.entries(raw)) {
      if (
        !KEY_ID.test(id) ||
        typeof key !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(key)
      )
        return null;
      const decoded = Buffer.from(key, "base64url");
      if (decoded.length !== 32 || decoded.toString("base64url") !== key)
        return null;
      keys.set(id, decoded);
    }
    return keys.has(activeKey)
      ? {
          provider,
          clientId,
          clientSecret,
          redirectUri,
          activeKey,
          keys,
          scopes,
          graphVersion,
        }
      : null;
  } catch {
    return null;
  }
}

export function isMetaProvider(
  provider: OAuthProvider,
): provider is "META" | "META_ADS_WRITE" {
  return provider === "META" || provider === "META_ADS_WRITE";
}

export function googleCalendarPilotId(businessId: string) {
  const calendarId =
    process.env.ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_CALENDAR_ID;
  return process.env.ORZELL_GOOGLE_CALENDAR_EVENTS_ENABLED === "true" &&
    process.env.ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_BUSINESS_ID ===
      businessId &&
    calendarId &&
    calendarId.length <= 254 &&
    /^[A-Za-z0-9_-]+@group\.calendar\.google\.com$/.test(calendarId)
    ? calendarId
    : null;
}

export function oauthAllowedForBusiness(
  provider: OAuthProvider,
  businessId: string,
) {
  if (provider === "GOOGLE_CALENDAR_EVENTS")
    return googleCalendarPilotId(businessId) !== null;
  if (provider === "META_ADS_WRITE")
    return (
      process.env.ORZELL_META_ADS_DRAFT_ENABLED === "true" &&
      process.env.ORZELL_META_ADS_DRAFT_PILOT_BUSINESS_ID === businessId &&
      /^[0-9]{1,32}$/.test(
        process.env.ORZELL_META_ADS_DRAFT_PILOT_ACCOUNT_ID ?? "",
      ) &&
      process.env.ORZELL_META_GRAPH_VERSION === "v27.0"
    );
  if (provider === "TIKTOK_DIRECT") return tiktokDirectAllowed(businessId);
  if (provider === "GOOGLE_ANALYTICS")
    return (
      process.env.ORZELL_GOOGLE_ANALYTICS_REPORT_ENABLED === "true" &&
      process.env.ORZELL_GOOGLE_ANALYTICS_PILOT_BUSINESS_ID === businessId
    );
  if (provider === "GOOGLE_ADS")
    return (
      process.env.ORZELL_GOOGLE_ADS_SYNC_ENABLED === "true" &&
      process.env.ORZELL_GOOGLE_ADS_PILOT_BUSINESS_ID === businessId
    );
  return true;
}

export function googleOAuthConfig(env: NodeJS.ProcessEnv = process.env) {
  return oauthConfig("GOOGLE", env);
}
export type OAuthConfig = NonNullable<ReturnType<typeof oauthConfig>>;

export function oauthUnavailable() {
  return new ServiceUnavailableException("Google connection is unavailable");
}

export const stateDigest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");

export function authorizationUrl(
  config: OAuthConfig,
  state: string,
  verifier: string,
) {
  const url = new URL(AUTHORIZE_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: config.scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: stateDigest(verifier),
    code_challenge_method: "S256",
  }).toString();
  return url.href;
}

function boundData(
  businessId: string,
  provider: OAuthProvider,
  purpose: string,
) {
  return Buffer.from(
    JSON.stringify(["ORZELL_CONNECTOR_V1", businessId, provider, purpose]),
  );
}

export function seal(
  config: OAuthConfig,
  businessId: string,
  purpose: string,
  secret: string,
) {
  const key = config.keys.get(config.activeKey);
  if (!key || !SECRET.test(secret)) throw oauthUnavailable();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(boundData(businessId, config.provider, purpose));
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [
    config.activeKey,
    iv.toString("base64url"),
    encrypted.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(".");
}

export function unseal(
  config: OAuthConfig,
  businessId: string,
  purpose: string,
  value: string,
) {
  const [id, ivText, dataText, tagText, ...extra] = value.split(".");
  const key = id && config.keys.get(id);
  if (
    !key ||
    !ivText ||
    !dataText ||
    !tagText ||
    extra.length ||
    ![ivText, dataText, tagText].every((part) => BASE64URL.test(part))
  )
    throw oauthUnavailable();
  try {
    const iv = Buffer.from(ivText, "base64url");
    const data = Buffer.from(dataText, "base64url");
    const tag = Buffer.from(tagText, "base64url");
    if (iv.length !== 12 || tag.length !== 16 || data.length > 8192)
      throw oauthUnavailable();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(boundData(businessId, config.provider, purpose));
    decipher.setAuthTag(tag);
    const clear = Buffer.concat([
      decipher.update(data),
      decipher.final(),
    ]).toString("utf8");
    if (!SECRET.test(clear)) throw oauthUnavailable();
    return clear;
  } catch {
    throw oauthUnavailable();
  }
}

export async function requestGoogleToken(
  config: OAuthConfig,
  grant: { code: string; verifier: string } | { refresh: string },
  request: typeof fetch = fetch,
) {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    ...("code" in grant
      ? {
          grant_type: "authorization_code",
          code: grant.code,
          code_verifier: grant.verifier,
          redirect_uri: config.redirectUri,
        }
      : { grant_type: "refresh_token", refresh_token: grant.refresh }),
  });
  try {
    const response = await request(TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    const token = (await tokenResponse(response)) as {
      error?: unknown;
      token_type?: unknown;
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
      scope?: unknown;
    };
    if (response.status === 400 && token.error === "invalid_grant") return null;
    if (
      !response.ok ||
      typeof token.token_type !== "string" ||
      token.token_type.toLowerCase() !== "bearer" ||
      typeof token.access_token !== "string" ||
      !SECRET.test(token.access_token) ||
      typeof token.expires_in !== "number" ||
      !Number.isSafeInteger(token.expires_in) ||
      token.expires_in <= 60 ||
      token.expires_in > 86_400 ||
      (token.scope !== undefined &&
        (typeof token.scope !== "string" ||
          !config.scopes.every((scope) =>
            (token.scope as string).split(/\s+/).includes(scope),
          ))) ||
      (token.refresh_token !== undefined &&
        (typeof token.refresh_token !== "string" ||
          !SECRET.test(token.refresh_token)))
    )
      throw oauthUnavailable();
    return {
      access: token.access_token,
      refresh: token.refresh_token,
      expiresAt: new Date(Date.now() + token.expires_in * 1000),
    };
  } catch {
    throw oauthUnavailable();
  }
}
