import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleAnalyticsService } from "./google-analytics.service.js";
import { oauthConfig } from "../connectors/google-oauth.js";

const user = {
  id: "actor",
  email: "synthetic@example.test",
  role: "BUSINESS_OWNER" as const,
  sessionId: "session",
};
const assertBusinessAccess = vi.fn().mockResolvedValue(undefined);
const getAccessToken = vi.fn().mockResolvedValue("synthetic-token");
const transport = vi.fn();
const service = new GoogleAnalyticsService(
  { assertBusinessAccess } as never,
  { getAccessToken } as never,
);
const headers = ["activeUsers", "sessions", "screenPageViews"].map((name) => ({
  name,
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", transport);
  vi.stubEnv("ORZELL_GOOGLE_ANALYTICS_REPORT_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_ANALYTICS_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_GOOGLE_ANALYTICS_PROPERTY_ID", "1234");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Analytics report", () => {
  it("requests a separate read-only OAuth scope", () => {
    const config = oauthConfig("GOOGLE_ANALYTICS", {
      ORZELL_GOOGLE_ANALYTICS_OAUTH_ENABLED: "true",
      ORZELL_GOOGLE_ANALYTICS_OAUTH_CLIENT_ID:
        "synthetic.apps.googleusercontent.com",
      ORZELL_GOOGLE_ANALYTICS_OAUTH_CLIENT_SECRET: "synthetic-secret",
      ORZELL_GOOGLE_ANALYTICS_OAUTH_REDIRECT_URI:
        "https://api.example.test/connectors/oauth/google_analytics/callback",
      ORZELL_CONNECTOR_KEYS: JSON.stringify({
        primary: Buffer.alloc(32, 1).toString("base64url"),
      }),
      ORZELL_CONNECTOR_ACTIVE_KEY: "primary",
    });
    expect(config?.scopes).toEqual([
      "https://www.googleapis.com/auth/analytics.readonly",
    ]);
  });

  it("enforces membership, pilot business and property before retrieving a token", async () => {
    assertBusinessAccess.mockRejectedValueOnce(new Error("denied"));
    await expect(service.report(user, "pilot")).rejects.toThrow("denied");
    await expect(service.report(user, "other")).rejects.toThrow("unavailable");
    vi.stubEnv("ORZELL_GOOGLE_ANALYTICS_PROPERTY_ID", "123/456");
    await expect(service.report(user, "pilot")).rejects.toThrow("unavailable");
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("reads only fixed aggregates from the configured property", async () => {
    transport.mockResolvedValueOnce(
      Response.json({
        metricHeaders: headers,
        rowCount: 1,
        rows: [
          { metricValues: [{ value: "8" }, { value: "12" }, { value: "15" }] },
        ],
      }),
    );
    await expect(service.report(user, "pilot")).resolves.toEqual({
      businessId: "pilot",
      days: 30,
      totals: { activeUsers: 8, sessions: 12, screenPageViews: 15 },
    });
    expect(getAccessToken).toHaveBeenCalledWith(
      user,
      "pilot",
      "GOOGLE_ANALYTICS",
    );
    const call = transport.mock.calls[0];
    if (!call) throw new Error("Report request missing");
    const [url, options] = call;
    expect(String(url)).toBe(
      "https://analyticsdata.googleapis.com/v1beta/properties/1234:runReport",
    );
    expect(JSON.parse(options.body)).toEqual({
      dateRanges: [{ startDate: "30daysAgo", endDate: "yesterday" }],
      metrics: headers,
      limit: "1",
    });
  });

  it("distinguishes an empty report and rejects misordered headers", async () => {
    transport.mockResolvedValueOnce(Response.json({ metricHeaders: headers }));
    await expect(service.report(user, "pilot")).resolves.toMatchObject({
      totals: null,
    });
    transport.mockResolvedValueOnce(
      Response.json({ metricHeaders: [...headers].reverse() }),
    );
    await expect(service.report(user, "pilot")).rejects.toThrow("unavailable");
  });
});
