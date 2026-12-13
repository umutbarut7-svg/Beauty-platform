import { afterEach, describe, expect, it, vi } from "vitest";
import { MetaAdsDraftService } from "./meta-ads-draft.js";

const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;
const approval = {
  expectedAccountId: "100",
  approved: true,
  categoryDeclaration: "NO_SPECIAL_AD_CATEGORY",
} as const;

function fixture() {
  vi.stubEnv("ORZELL_META_ADS_DRAFT_ENABLED", "true");
  vi.stubEnv("ORZELL_META_ADS_DRAFT_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_META_ADS_DRAFT_PILOT_ACCOUNT_ID", "100");
  vi.stubEnv("ORZELL_META_GRAPH_VERSION", "v27.0");
  const row = {
    name: "Local Meta draft",
    currency: "TRY",
    qualificationRules: {
      kind: "ORZELL_AD_DRAFT_V1",
      serviceId: "service",
    } as Record<string, unknown>,
  };
  const update = vi.fn(
    async (input: {
      data: { qualificationRules: typeof row.qualificationRules };
    }) => {
      row.qualificationRules = input.data.qualificationRules;
    },
  );
  const tx = {
    $queryRaw: vi.fn(),
    growthCampaign: { findFirst: vi.fn(async () => row), update },
  };
  const db = {
    ...tx,
    $transaction: vi.fn((run: (transaction: typeof tx) => Promise<unknown>) =>
      run(tx),
    ),
  };
  const audit = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("fixture-meta-ads-write");
  const permission = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const service = new MetaAdsDraftService(
    db as never,
    { assertBusinessAccess: permission } as never,
    { getAccessToken: token } as never,
    { record: audit } as never,
  );
  return { service, row, update, audit, request, token };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Meta Ads paused campaign shell", () => {
  it("uses explicit pilot grant and sends no budget, ad set, ad or activation; verifies and persists the provider receipt", async () => {
    const f = fixture();
    f.request.mockResolvedValueOnce(
      Response.json({ id: "act_100", account_id: "100", currency: "TRY" }),
    );
    f.request.mockResolvedValueOnce(Response.json({ id: "900" }));
    f.request.mockResolvedValueOnce(
      Response.json({
        id: "900",
        account_id: "100",
        status: "PAUSED",
        objective: "OUTCOME_TRAFFIC",
      }),
    );
    const result = {
      businessId: "pilot",
      draftId: "draft",
      accountId: "100",
      campaignId: "900",
      status: "CREATED_PAUSED",
    };
    await expect(
      f.service.create(user, "pilot", "draft", approval),
    ).resolves.toEqual(result);
    expect(f.token).toHaveBeenCalledWith(user, "pilot", "META_ADS_WRITE");
    const [url, request] = f.request.mock.calls[1]!;
    expect(String(url)).toBe(
      "https://graph.facebook.com/v27.0/act_100/campaigns",
    );
    expect(JSON.parse(String(request?.body))).toEqual({
      name: "Local Meta draft",
      objective: "OUTCOME_TRAFFIC",
      status: "PAUSED",
      special_ad_categories: [],
      is_adset_budget_sharing_enabled: false,
    });
    expect(f.row.qualificationRules).toMatchObject({
      serviceId: "service",
      metaCampaignShell: {
        status: "CREATED_PAUSED",
        campaignId: "900",
        accountId: "100",
      },
    });
    await expect(
      f.service.create(
        { ...user, id: "other-owner" },
        "pilot",
        "draft",
        approval,
      ),
    ).resolves.toEqual(result);
    expect(f.request).toHaveBeenCalledTimes(3);
  });

  it("requires distinct pilot business and matching expected account before obtaining any token", async () => {
    const f = fixture();
    await expect(
      f.service.create(user, "other", "draft", approval),
    ).rejects.toThrow("unavailable");
    await expect(
      f.service.create(user, "pilot", "draft", {
        ...approval,
        expectedAccountId: "200",
      }),
    ).rejects.toThrow("unavailable");
    expect(f.token).not.toHaveBeenCalled();
    expect(f.request).not.toHaveBeenCalled();
  });

  it("keeps an ambiguous provider response in durable reconciliation state and does not dispatch twice", async () => {
    const f = fixture();
    f.request.mockResolvedValueOnce(
      Response.json({ id: "act_100", account_id: "100", currency: "TRY" }),
    );
    f.request.mockResolvedValueOnce(Response.json({ id: "900" }));
    f.request.mockResolvedValueOnce(
      Response.json({
        id: "900",
        account_id: "100",
        status: "ACTIVE",
        objective: "OUTCOME_TRAFFIC",
      }),
    );
    await expect(
      f.service.create(user, "pilot", "draft", approval),
    ).rejects.toThrow("unavailable");
    expect(f.row.qualificationRules.metaCampaignShell).toEqual({
      status: "SENDING",
      accountId: "100",
    });
    await expect(
      f.service.create(user, "pilot", "draft", approval),
    ).rejects.toThrow("manual review");
    expect(f.request).toHaveBeenCalledTimes(3);
    expect(f.audit).toHaveBeenCalledTimes(1);
  });
});
