import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleAdsValidationService } from "./google-ads-validation.js";

const user = {
  id: "u1",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
} as const;
const input = {
  accountId: "0123456789",
  dailyBudgetMinor: "5000",
  maximumCpcMinor: "120",
  geoTargetId: "2792",
  exactKeyword: "saç bakımı",
  headlines: ["Bakım seçenekleri", "Randevu alın", "Hizmeti inceleyin"],
  descriptions: ["Bakım hizmeti ayrıntıları.", "Uygun randevulara bakın."],
  euPoliticalAdvertising: false,
  approved: true as const,
};

function fixture() {
  vi.stubEnv("ORZELL_GOOGLE_ADS_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_ADS_VALIDATE_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_ADS_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_GOOGLE_ADS_API_VERSION", "v26");
  vi.stubEnv("ORZELL_GOOGLE_ADS_DEVELOPER_TOKEN", "fixture-developer-token");
  vi.stubEnv("ORZELL_PUBLIC_ORIGIN", "https://booking.example.test");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const findDraft = vi
    .fn()
    .mockResolvedValue({
      name: "Local draft",
      currency: "TRY",
      budgetMinor: 10000n,
      qualificationRules: { serviceId: "svc" },
    });
  const permission = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("fixture-access");
  const offer = vi
    .fn()
    .mockResolvedValue({ locations: [{}], professionals: [{}] });
  const audit = vi.fn().mockResolvedValue(undefined);
  const service = new GoogleAdsValidationService(
    { growthCampaign: { findFirst: findDraft } } as never,
    { assertBusinessAccess: permission } as never,
    { getAccessToken: token } as never,
    { resolve: offer } as never,
    { record: audit } as never,
  );
  return { service, fetcher, findDraft, permission, token, offer, audit };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Ads Search draft validation only", () => {
  it("validates a paused provider proposal with exact approved draft scope and returns only its receipt", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        results: [
          {
            customer: {
              id: input.accountId,
              currencyCode: "TRY",
              manager: false,
            },
          },
        ],
      }),
    );
    f.fetcher.mockResolvedValueOnce(Response.json({}));
    await expect(
      f.service.validate(user, "pilot", "draft", input),
    ).resolves.toEqual({
      businessId: "pilot",
      draftId: "draft",
      accountId: input.accountId,
      status: "VALIDATED_ONLY",
    });
    expect(f.findDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: "pilot",
          id: "draft",
          status: "DRAFT",
          channels: { equals: ["GOOGLE_ADS"] },
        }),
      }),
    );
    expect(f.token).toHaveBeenCalledWith(user, "pilot", "GOOGLE_ADS");
    const [url, request] = f.fetcher.mock.calls[1]!;
    expect(String(url)).toBe(
      "https://googleads.googleapis.com/v26/customers/0123456789/googleAds:mutate",
    );
    const payload = JSON.parse(String(request?.body));
    expect(payload).toMatchObject({
      validateOnly: true,
      partialFailure: false,
      mutateOperations: [
        { campaignBudgetOperation: { create: { amountMicros: "50000000" } } },
        {
          campaignOperation: {
            create: {
              status: "PAUSED",
              advertisingChannelType: "SEARCH",
              containsEuPoliticalAdvertising:
                "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
            },
          },
        },
        {
          campaignCriterionOperation: {
            create: {
              location: { geoTargetConstant: "geoTargetConstants/2792" },
            },
          },
        },
        {
          adGroupOperation: {
            create: { status: "PAUSED", cpcBidMicros: "1200000" },
          },
        },
        {
          adGroupCriterionOperation: {
            create: {
              status: "PAUSED",
              keyword: { text: "saç bakımı", matchType: "EXACT" },
            },
          },
        },
        {
          adGroupAdOperation: {
            create: {
              status: "PAUSED",
              ad: {
                finalUrls: [
                  "https://booking.example.test/discover/service?businessId=pilot&serviceId=svc",
                ],
              },
            },
          },
        },
      ],
    });
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "growth.google_ads_draft.validated",
        resourceId: "draft",
      }),
    );
  });

  it("rejects a wrong tenant, unapproved or over-budget draft before acquiring access", async () => {
    const f = fixture();
    await expect(
      f.service.validate(user, "other", "draft", input),
    ).rejects.toThrow("unavailable");
    await expect(
      f.service.validate(user, "pilot", "draft", {
        ...input,
        approved: false as true,
      }),
    ).rejects.toThrow("confirmation");
    await expect(
      f.service.validate(user, "pilot", "draft", {
        ...input,
        dailyBudgetMinor: "10001",
      }),
    ).rejects.toThrow("budget");
    expect(f.token).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it("rejects a wrong account currency before any mutate request and rejects actual provider mutations", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        results: [{ customer: { id: input.accountId, currencyCode: "USD" } }],
      }),
    );
    await expect(
      f.service.validate(user, "pilot", "draft", input),
    ).rejects.toThrow("currency");
    expect(f.fetcher).toHaveBeenCalledOnce();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        results: [{ customer: { id: input.accountId, currencyCode: "TRY" } }],
      }),
    );
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        mutateOperationResponses: [
          { campaignResult: { resourceName: "created" } },
        ],
      }),
    );
    await expect(
      f.service.validate(user, "pilot", "draft", input),
    ).rejects.toThrow("unavailable");
    expect(f.audit).not.toHaveBeenCalled();
  });
});
