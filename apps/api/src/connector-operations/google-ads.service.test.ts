import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleAdsService } from "./google-ads.service.js";

const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;

function fixture() {
  vi.stubEnv("ORZELL_GOOGLE_ADS_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_ADS_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_GOOGLE_ADS_API_VERSION", "v26");
  vi.stubEnv("ORZELL_GOOGLE_ADS_DEVELOPER_TOKEN", "fixture-developer-token");
  const permissions = vi.fn();
  const token = vi.fn().mockResolvedValue("fixture-ads-access");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const service = new GoogleAdsService(
    { assertBusinessAccess: permissions } as never,
    { getAccessToken: token } as never,
  );
  return { service, permissions, token, fetcher };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Ads inventory", () => {
  it("only makes an authenticated GET to the configured Google endpoint and projects account IDs", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        resourceNames: ["customers/0123456789"],
        internal: "fixture",
      }),
    );
    await expect(f.service.accounts(user, "pilot")).resolves.toEqual({
      businessId: "pilot",
      items: [{ id: "0123456789" }],
    });
    expect(f.permissions).toHaveBeenCalledWith(user, "pilot", "growth:manage");
    expect(f.token).toHaveBeenCalledWith(user, "pilot", "GOOGLE_ADS");
    expect(f.fetcher).toHaveBeenCalledWith(
      new URL(
        "https://googleads.googleapis.com/v26/customers:listAccessibleCustomers",
      ),
      expect.objectContaining({
        method: "GET",
        headers: {
          authorization: "Bearer fixture-ads-access",
          "developer-token": "fixture-developer-token",
        },
        redirect: "error",
      }),
    );
  });

  it("fails closed for another tenant or missing credentials before retrieving a token", async () => {
    const f = fixture();
    await expect(f.service.accounts(user, "other")).rejects.toThrow(
      "unavailable",
    );
    vi.stubEnv("ORZELL_GOOGLE_ADS_DEVELOPER_TOKEN", "");
    await expect(f.service.accounts(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
    expect(f.token).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid or duplicate provider resource names", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({ resourceNames: ["accounts/1"] }),
    );
    await expect(f.service.accounts(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        resourceNames: ["customers/0123456789", "customers/0123456789"],
      }),
    );
    await expect(f.service.accounts(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
  });
});
