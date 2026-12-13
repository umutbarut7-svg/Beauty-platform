import { afterEach, expect, it, vi } from "vitest";
import {
  oauthAllowedForBusiness,
  oauthConfig,
} from "../connectors/google-oauth.js";

afterEach(() => vi.unstubAllEnvs());

it("requires a separate Meta Ads write grant on the selected pilot only", () => {
  vi.stubEnv("ORZELL_META_GRAPH_VERSION", "v27.0");
  vi.stubEnv("ORZELL_META_ADS_DRAFT_ENABLED", "true");
  vi.stubEnv("ORZELL_META_ADS_DRAFT_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_META_ADS_DRAFT_PILOT_ACCOUNT_ID", "100");
  vi.stubEnv("ORZELL_CONNECTOR_ACTIVE_KEY", "test");
  vi.stubEnv(
    "ORZELL_CONNECTOR_KEYS",
    JSON.stringify({ test: Buffer.alloc(32, 9).toString("base64url") }),
  );
  for (const [provider, slug] of [
    ["META", "meta"],
    ["META_ADS_WRITE", "meta_ads_write"],
  ]) {
    const prefix = `ORZELL_${provider}_OAUTH_`;
    vi.stubEnv(prefix + "ENABLED", "true");
    vi.stubEnv(prefix + "CLIENT_ID", "100");
    vi.stubEnv(prefix + "CLIENT_SECRET", "synthetic-secret");
    vi.stubEnv(
      prefix + "REDIRECT_URI",
      `https://example.test/connectors/oauth/${slug}/callback`,
    );
  }
  expect(oauthAllowedForBusiness("META_ADS_WRITE", "other")).toBe(false);
  expect(oauthAllowedForBusiness("META_ADS_WRITE", "pilot")).toBe(true);
  expect(oauthConfig("META_ADS_WRITE")?.scopes).toEqual(["ads_management"]);
  expect(oauthConfig("META")?.scopes).not.toContain("ads_management");
  expect(oauthAllowedForBusiness("META", "other")).toBe(true);
});
