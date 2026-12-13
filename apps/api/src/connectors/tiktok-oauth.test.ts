import { describe, expect, it, vi } from "vitest";
import type { OAuthConfig } from "./google-oauth.js";
import { requestTiktokToken, tiktokAuthorizationUrl } from "./tiktok-oauth.js";

const config: OAuthConfig = {
  provider: "TIKTOK",
  clientId: "synthetic-app",
  clientSecret: "synthetic-secret",
  redirectUri: "https://example.test/connectors/oauth/tiktok/callback",
  activeKey: "v1",
  keys: new Map(),
  scopes: ["user.info.basic", "video.list"],
  graphVersion: undefined,
};

function grant(extra: Record<string, unknown> = {}) {
  return Response.json({
    token_type: "Bearer",
    expires_in: 7200,
    access_token: "synthetic-access",
    refresh_token: "synthetic-rotated-refresh",
    scope: "user.info.basic,video.list",
    ...extra,
  });
}

describe("TikTok OAuth Web transport", () => {
  it("authorizes through the fixed HTTPS endpoint with state and the inventory-only scopes", () => {
    const url = new URL(tiktokAuthorizationUrl(config, "state"));
    expect(url.origin + url.pathname).toBe(
      "https://www.tiktok.com/v2/auth/authorize/",
    );
    expect(url.searchParams.get("state")).toBe("state");
    expect(url.searchParams.get("scope")).toBe("user.info.basic,video.list");
    expect(url.searchParams.get("client_secret")).toBeNull();
  });

  it("uses the exact server redirect URI and returns a validated rotating grant", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(grant())
      .mockResolvedValueOnce(grant());
    await expect(
      requestTiktokToken(config, { code: "synthetic-code" }, request),
    ).resolves.toMatchObject({
      access: "synthetic-access",
      refresh: "synthetic-rotated-refresh",
    });
    expect(request.mock.calls[0]?.[0]).toBe(
      "https://open.tiktokapis.com/v2/oauth/token/",
    );
    const body: URLSearchParams = request.mock.calls[0]?.[1].body;
    expect(body.get("client_key")).toBe(config.clientId);
    expect(body.get("redirect_uri")).toBe(config.redirectUri);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(request.mock.calls[0]?.[1].redirect).toBe("error");

    await expect(
      requestTiktokToken(config, { refresh: "old-refresh" }, request),
    ).resolves.toMatchObject({
      refresh: "synthetic-rotated-refresh",
    });
    const refresh: URLSearchParams = request.mock.calls[1]?.[1].body;
    expect(refresh.get("refresh_token")).toBe("old-refresh");
    expect(refresh.get("grant_type")).toBe("refresh_token");
  });

  it("rejects a partial grant and distinguishes an invalid refresh", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(grant({ scope: "user.info.basic" }))
      .mockResolvedValueOnce(
        Response.json({ error: "invalid_grant" }, { status: 400 }),
      );
    await expect(
      requestTiktokToken(config, { code: "synthetic-code" }, request),
    ).rejects.toThrow("connection is unavailable");
    await expect(
      requestTiktokToken(config, { refresh: "old-refresh" }, request),
    ).resolves.toBeNull();
  });
});
