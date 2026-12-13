import { describe, expect, it, vi } from "vitest";
import { AdDraftService } from "./ad-drafts.js";

const user = {
  id: "creator",
  email: "test@example.test",
  role: "BUSINESS_OWNER",
} as const;
const input = {
  name: "Bakım",
  copy: "Bakım randevusu",
  serviceId: "svc",
  channel: "META",
  budgetMinor: "1500",
  requestId: "unique-123",
} as const;

describe("local advertisement drafts", () => {
  it("saves an inactive draft, replays the same request and rejects changed intent", async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const create = vi.fn().mockImplementation(async ({ data }) => {
      findUnique.mockResolvedValue(data);
      return data;
    });
    const tx = {
      $queryRaw: vi.fn(),
      growthCampaign: { findUnique, create },
      tenantGlobalizationProfile: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ marketId: "TR", preferredCurrency: "TRY" }),
      },
      service: {
        findFirst: vi.fn().mockResolvedValue({ id: "svc", currency: "TRY" }),
      },
    };
    const permissions = { assertBusinessAccess: vi.fn() };
    const audit = { record: vi.fn() };
    const service = new AdDraftService(
      {
        $transaction: async (work: (value: typeof tx) => unknown) => work(tx),
      } as never,
      permissions as never,
      audit as never,
    );
    const first = await service.create(user, "tenant", input);
    expect(first).toMatchObject({
      businessId: "tenant",
      status: "DRAFT",
      currency: "TRY",
      budgetMinor: "1500",
      serviceId: "svc",
    });
    const replay = await service.create(user, "tenant", input);
    expect(replay).toEqual(first);
    expect(create).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledOnce();
    expect(tx.service.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ businessId: "tenant" }),
      }),
    );
    await expect(
      service.create(user, "tenant", { ...input, budgetMinor: "1600" }),
    ).rejects.toThrow("request changed");
    expect(create).toHaveBeenCalledOnce();
  });

  it("denies a user before opening a draft transaction", async () => {
    const $transaction = vi.fn();
    const permissions = {
      assertBusinessAccess: vi.fn().mockRejectedValue(new Error("denied")),
    };
    const service = new AdDraftService(
      { $transaction } as never,
      permissions as never,
      {} as never,
    );
    await expect(service.create(user, "tenant", input)).rejects.toThrow(
      "denied",
    );
    expect($transaction).not.toHaveBeenCalled();
  });
});
