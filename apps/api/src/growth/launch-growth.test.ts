import { afterEach, describe, it, expect, vi } from "vitest";
import { LaunchGrowthService } from "./launch-growth.js";
const user = { id: "u", role: "CUSTOMER" as const, email: "u@example.test" };
afterEach(() => vi.unstubAllEnvs());
describe("launch interest and referral scope", () => {
  it("requires enrollment flag and consent; withdrawal always remains available", async () => {
    const store = {
      upsert: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(null),
      deleteMany: vi.fn(),
    };
    const service = new LaunchGrowthService({ launchInterest: store } as never);
    vi.stubEnv("ORZELL_LAUNCH_INTEREST_ENABLED", "false");
    await expect(
      service.join(user, { consentVersion: "LAUNCH_INTEREST_V1" }),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv("ORZELL_LAUNCH_INTEREST_ENABLED", "true");
    await expect(
      service.join(user, { consentVersion: "other" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(store.upsert).not.toHaveBeenCalled();
    await service.join(user, { consentVersion: "LAUNCH_INTEREST_V1" });
    expect(store.upsert).toHaveBeenCalledWith({
      where: { ownerId: "u" },
      create: { ownerId: "u", consentVersion: "LAUNCH_INTEREST_V1" },
      update: {},
    });
    vi.stubEnv("ORZELL_LAUNCH_INTEREST_ENABLED", "false");
    await service.withdraw(user);
    expect(store.deleteMany).toHaveBeenCalledWith({ where: { ownerId: "u" } });
  });
  it("returns only minimal owned eligible codes and refuses exhausted or foreign program", async () => {
    vi.stubEnv("ORZELL_REFERRAL_SHARE_ENABLED", "true");
    const row = {
      code: "ABC123",
      expiresAt: null,
      usageLimit: 1,
      usageCount: 0,
      businessId: "b",
      marketId: "m",
      business: { name: "Salon" },
      program: { businessId: "b", marketId: "m" },
    };
    const findMany = vi.fn().mockResolvedValue([
      row,
      { ...row, code: "ABC124", usageCount: 1 },
      {
        ...row,
        code: "ABC125",
        program: { businessId: "other", marketId: "m" },
      },
    ]);
    const service = new LaunchGrowthService({
      referralCode: { findMany },
    } as never);
    expect(await service.ownCodes(user)).toEqual({
      actorId: "u",
      items: [{ code: "ABC123", businessName: "Salon", expiresAt: null }],
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ ownerId: "u", ownerType: "USER" }),
      }),
    );
  });
});
