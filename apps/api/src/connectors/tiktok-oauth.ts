import { oauthUnavailable, type OAuthConfig } from "./google-oauth.js";

const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const SECRET = /^[\x21-\x7e]{1,8192}$/;
const MAX_RESPONSE_BYTES = 64 * 1024;

export function tiktokAuthorizationUrl(config: OAuthConfig, state: string) {
  const url = new URL(AUTHORIZE_URL);
  // All ORZELL clients hand off to the registered HTTPS server/Web flow.
  url.search = new URLSearchParams({
    client_key: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: config.scopes.join(","),
    state,
  }).toString();
  return url.href;
}

async function tokenResponse(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw oauthUnavailable();
  const decoder = new TextDecoder();
  let result = "";
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw oauthUnavailable();
    }
    result += decoder.decode(value, { stream: true });
  }
  const raw: unknown = JSON.parse(result + decoder.decode());
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw oauthUnavailable();
  return raw as Record<string, unknown>;
}

export async function requestTiktokToken(
  config: OAuthConfig,
  grant: { code: string } | { refresh: string },
  request: typeof fetch = fetch,
) {
  const body = new URLSearchParams({
    client_key: config.clientId,
    client_secret: config.clientSecret,
    ...("code" in grant
      ? {
          grant_type: "authorization_code",
          code: grant.code,
          redirect_uri: config.redirectUri,
        }
      : { grant_type: "refresh_token", refresh_token: grant.refresh }),
  });
  try {
    const response = await request(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    const token = await tokenResponse(response);
    if (response.status === 400 && token.error === "invalid_grant") return null;
    const { access_token, refresh_token, expires_in, token_type, scope } =
      token;
    if (
      !response.ok ||
      typeof token_type !== "string" ||
      token_type.toLowerCase() !== "bearer" ||
      typeof access_token !== "string" ||
      !SECRET.test(access_token) ||
      typeof refresh_token !== "string" ||
      !SECRET.test(refresh_token) ||
      typeof expires_in !== "number" ||
      !Number.isSafeInteger(expires_in) ||
      expires_in <= 60 ||
      expires_in > 86_400 ||
      typeof scope !== "string" ||
      !config.scopes.every((required) => scope.split(",").includes(required))
    )
      throw oauthUnavailable();
    return {
      access: access_token,
      refresh: refresh_token,
      expiresAt: new Date(Date.now() + expires_in * 1000),
    };
  } catch {
    throw oauthUnavailable();
  }
}
