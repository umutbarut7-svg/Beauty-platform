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
  const draft = {
    name: "Local draft",
    currency: "TRY",
    budgetMinor: 10000n,
    qualificationRules: { serviceId: "svc" },
  };
  const findDraft = vi.fn(async () => ({ ...draft }));
  const updateMany = vi.fn(async (change) => {
    if (change.where.qualificationRules.equals !== draft.qualificationRules)
      return { count: 0 };
    draft.qualificationRules = change.data.qualificationRules;
    return { count: 1 };
  });
  const permission = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("fixture-access");
  const offer = vi
    .fn()
    .mockResolvedValue({ locations: [{}], professionals: [{}] });
  const audit = vi.fn().mockResolvedValue(undefined);
  const service = new GoogleAdsValidationService(
    { growthCampaign: { findFirst: findDraft, updateMany } } as never,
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

describe("Google Ads paused campaign pilot", () => {
  function account() {
    return Response.json({
      results: [{ customer: { id: input.accountId, currencyCode: "TRY" } }],
    });
  }

  async function setup() {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_ADS_PAUSED_CREATE_ENABLED", "true");
    vi.stubEnv("ORZELL_GOOGLE_ADS_PAUSED_CREATE_ACCOUNT_ID", input.accountId);
    f.fetcher
      .mockResolvedValueOnce(account())
      .mockResolvedValueOnce(Response.json({}));
    const verification = await f.service.validate(
      user,
      "pilot",
      "draft",
      input,
    );
    if (
      !("validationFingerprint" in verification) ||
      !verification.validationFingerprint
    )
      throw new Error("Missing synthetic approval");
    return {
      ...f,
      proof: {
        ...input,
        createApproved: true as const,
        validationFingerprint: verification.validationFingerprint,
      },
    };
  }

  it("verifies the paused hierarchy and permanently consumes a racing approval", async () => {
    const f = await setup();
    const customer = "customers/" + input.accountId;
    const campaign = customer + "/campaigns/111";
    const group = customer + "/adGroups/222";
    const ad = customer + "/adGroupAds/222~333";
    f.fetcher
      .mockResolvedValueOnce(account())
      .mockResolvedValueOnce(account())
      .mockResolvedValueOnce(
        Response.json({
          mutateOperationResponses: [
            {},
            { campaignResult: { resourceName: campaign } },
            {},
            { adGroupResult: { resourceName: group } },
            {},
            { adGroupAdResult: { resourceName: ad } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          results: [
            {
              campaign: { resourceName: campaign, status: "PAUSED" },
              adGroup: { resourceName: group, status: "PAUSED" },
              adGroupAd: { resourceName: ad, status: "PAUSED" },
            },
          ],
        }),
      );
    const settled = await Promise.allSettled([
      f.service.createPaused(user, "pilot", "draft", f.proof),
      f.service.createPaused(user, "pilot", "draft", f.proof),
    ]);
    expect(settled.map((item) => item.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const payload = JSON.parse(String(f.fetcher.mock.calls[4]?.[1]?.body));
    expect(payload).toMatchObject({
      validateOnly: false,
      partialFailure: false,
    });
    expect(payload.mutateOperations).toEqual(
      JSON.parse(String(f.fetcher.mock.calls[1]?.[1]?.body)).mutateOperations,
    );
    await expect(
      f.service.status(user, "pilot", "draft"),
    ).resolves.toMatchObject({
      status: "CREATED_PAUSED",
      accountId: input.accountId,
      campaignId: "111",
    });
  });

  it("refuses changes to the proposal and pins an unverifiable provider result", async () => {
    const f = await setup();
    await expect(
      f.service.createPaused(user, "pilot", "draft", {
        ...f.proof,
        exactKeyword: "changed",
      }),
    ).rejects.toThrow("Fresh");
    expect(f.fetcher).toHaveBeenCalledTimes(2);
    f.fetcher
      .mockResolvedValueOnce(account())
      .mockResolvedValueOnce(Response.json({}));
    await expect(
      f.service.createPaused(user, "pilot", "draft", f.proof),
    ).rejects.toThrow("unavailable");
    await expect(
      f.service.status(user, "pilot", "draft"),
    ).resolves.toMatchObject({ status: "CHECK_PROVIDER" });
    await expect(
      f.service.createPaused(user, "pilot", "draft", f.proof),
    ).rejects.toThrow("Fresh");
    expect(f.fetcher).toHaveBeenCalledTimes(4);
  });
});
