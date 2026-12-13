import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const SCOPE = "https://www.googleapis.com/auth/business.manage";
const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const SECRET = /^[\x21-\x7e]{1,8192}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function googleOAuthConfig(env: NodeJS.ProcessEnv = process.env) {
  const {
    ORZELL_GOOGLE_OAUTH_ENABLED: enabled,
    ORZELL_GOOGLE_OAUTH_CLIENT_ID: clientId,
    ORZELL_GOOGLE_OAUTH_CLIENT_SECRET: clientSecret,
    ORZELL_GOOGLE_OAUTH_REDIRECT_URI: redirectUri,
    ORZELL_CONNECTOR_KEYS: rawKeys,
    ORZELL_CONNECTOR_ACTIVE_KEY: activeKey,
  } = env;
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
    !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId) ||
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
      !redirect.pathname.endsWith("/connectors/oauth/google/callback") ||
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
      ? { clientId, clientSecret, redirectUri, activeKey, keys }
      : null;
  } catch {
    return null;
  }
}

export type GoogleOAuthConfig = NonNullable<
  ReturnType<typeof googleOAuthConfig>
>;

export function oauthUnavailable() {
  return new ServiceUnavailableException("Google connection is unavailable");
}

export const stateDigest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");

export function authorizationUrl(
  config: GoogleOAuthConfig,
  state: string,
  verifier: string,
) {
  const url = new URL(AUTHORIZE_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: stateDigest(verifier),
    code_challenge_method: "S256",
  }).toString();
  return url.href;
}

function boundData(businessId: string, purpose: string) {
  return Buffer.from(
    JSON.stringify(["ORZELL_CONNECTOR_V1", businessId, "GOOGLE", purpose]),
  );
}

export function seal(
  config: GoogleOAuthConfig,
  businessId: string,
  purpose: string,
  secret: string,
) {
  const key = config.keys.get(config.activeKey);
  if (!key || !SECRET.test(secret)) throw oauthUnavailable();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(boundData(businessId, purpose));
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
  config: GoogleOAuthConfig,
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
    decipher.setAAD(boundData(businessId, purpose));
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
  config: GoogleOAuthConfig,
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
    const token = (await response.json()) as {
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
          !token.scope.split(/\s+/).includes(SCOPE))) ||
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
