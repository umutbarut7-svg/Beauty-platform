import { afterEach, describe, expect, it, vi } from "vitest";
import { MetaAdsService } from "./meta-ads.service.js";

const user = {
  id: "owner",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
} as const;
const account = {
  id: "act_42",
  account_id: "42",
  name: "Salon",
  currency: "TRY",
};

function fixture() {
  vi.stubEnv("ORZELL_META_ADS_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_META_GRAPH_VERSION", "v27.0");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const access = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("ads-token");
  const service = new MetaAdsService(
    { assertBusinessAccess: access } as never,
    { getAccessToken: token } as never,
  );
  return { fetcher, access, token, service };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Meta Ads read-only insights", () => {
  it("reads exact account-level metrics with currency and decimal precision", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [account] }));
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        data: [
          {
            account_id: "42",
            account_currency: "TRY",
            spend: "12345.67",
            impressions: "1234567890123456789",
            clicks: "107",
            date_start: "2026-12-04",
            date_stop: "2026-12-10",
            providerPrivate: "ignore",
          },
        ],
      }),
    );
    await expect(f.service.insights(user, "salon", "42")).resolves.toEqual({
      businessId: "salon",
      accountId: "42",
      window: "LAST_7_DAYS",
      metrics: {
        currency: "TRY",
        spend: "12345.67",
        impressions: "1234567890123456789",
        clicks: "107",
        startDate: "2026-12-04",
        endDate: "2026-12-10",
      },
    });
    expect(f.access).toHaveBeenCalledWith(user, "salon", "growth:manage");
    expect(f.token).toHaveBeenCalledWith(user, "salon", "META");
    const [url, options] = f.fetcher.mock.calls[1]!;
    expect(String(url)).toContain(
      "/v27.0/act_42/insights?level=account&date_preset=last_7d",
    );
    expect(options).toMatchObject({ method: "GET", redirect: "error" });
  });

  it("blocks disabled access, another account, and a mismatched receipt", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_META_ADS_SYNC_ENABLED", "false");
    await expect(f.service.insights(user, "salon", "42")).rejects.toThrow(
      "unavailable",
    );
    expect(f.fetcher).not.toHaveBeenCalled();

    vi.stubEnv("ORZELL_META_ADS_SYNC_ENABLED", "true");
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [account] }));
    await expect(f.service.insights(user, "salon", "999")).rejects.toThrow(
      "verified",
    );
    expect(f.fetcher).toHaveBeenCalledOnce();

    f.fetcher.mockResolvedValueOnce(Response.json({ data: [account] }));
    f.fetcher.mockResolvedValueOnce(
      Response.json({ data: [{ account_id: "999" }] }),
    );
    await expect(f.service.insights(user, "salon", "42")).rejects.toThrow(
      "unavailable",
    );
  });
});
