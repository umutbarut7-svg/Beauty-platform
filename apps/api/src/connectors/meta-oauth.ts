import { tokenResponse } from "./oauth-response.js";
import { oauthUnavailable, type OAuthConfig } from "./google-oauth.js";

export function metaAuthorizationUrl(config: OAuthConfig, state: string) {
  const url = new URL(
    `https://www.facebook.com/${config.graphVersion}/dialog/oauth`,
  );
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: config.scopes.join(","),
    state,
  }).toString();
  return url.href;
}

function validToken(value: unknown): value is string {
  return typeof value === "string" && /^[\x21-\x7e]{1,8192}$/.test(value);
}

export async function requestMetaToken(
  config: OAuthConfig,
  code: string,
  request: typeof fetch = fetch,
) {
  try {
    const origin = `https://graph.facebook.com/${config.graphVersion}`;
    const read = async (path: string, params: Record<string, string>) => {
      const url = new URL(origin + path);
      url.search = new URLSearchParams(params).toString();
      const response = await request(url, {
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(3_000),
      });
      if (!response.ok) throw oauthUnavailable();
      return tokenResponse(response);
    };
    const app = {
      client_id: config.clientId,
      client_secret: config.clientSecret,
    };
    const short = (await read("/oauth/access_token", {
      ...app,
      code,
      redirect_uri: config.redirectUri,
    })) as { access_token?: unknown };
    if (!validToken(short.access_token)) throw oauthUnavailable();
    const extended = (await read("/oauth/access_token", {
      ...app,
      grant_type: "fb_exchange_token",
      fb_exchange_token: short.access_token,
    })) as { access_token?: unknown };
    if (!validToken(extended.access_token)) throw oauthUnavailable();
    const inspected = (await read("/debug_token", {
      input_token: extended.access_token,
      access_token: config.clientId + "|" + config.clientSecret,
    })) as {
      data?: {
        app_id?: unknown;
        is_valid?: unknown;
        type?: unknown;
        expires_at?: unknown;
        data_access_expires_at?: unknown;
        scopes?: unknown;
      };
    };
    const grant = inspected.data;
    if (
      !grant ||
      grant.app_id !== config.clientId ||
      grant.is_valid !== true ||
      grant.type !== "USER" ||
      !Array.isArray(grant.scopes) ||
      !config.scopes.every((scope) =>
        (grant.scopes as unknown[]).includes(scope),
      ) ||
      typeof grant.expires_at !== "number" ||
      !Number.isSafeInteger(grant.expires_at)
    )
      throw oauthUnavailable();
    const accessExpiry = grant.data_access_expires_at;
    if (
      accessExpiry !== undefined &&
      (typeof accessExpiry !== "number" ||
        !Number.isSafeInteger(accessExpiry) ||
        accessExpiry < 0)
    )
      throw oauthUnavailable();
    const expires = Math.min(
      grant.expires_at,
      accessExpiry || grant.expires_at,
    );
    if (
      expires * 1000 <= Date.now() + 60_000 ||
      expires * 1000 > Date.now() + 100 * 86_400_000
    )
      throw oauthUnavailable();
    return {
      access: extended.access_token,
      refresh: undefined,
      expiresAt: new Date(expires * 1000),
    };
  } catch {
    // Provider errors may include URL parameters and credentials.
    throw oauthUnavailable();
  }
}
