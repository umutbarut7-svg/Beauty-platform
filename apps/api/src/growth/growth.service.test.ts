import { describe, expect, it, vi } from "vitest";
import { GrowthService } from "./growth.service.js";
import type { AttributionTouchInput } from "./attribution-touch-input.js";
import { GrowthEngine } from "./growth-engine.service.js";
import { GlobalizationEngine } from "../globalization/globalization-engine.service.js";
const user = {
  id: "actor",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;
function setup(overrides: Record<string, unknown> = {}) {
  const db = {
    tenantGlobalizationProfile: {
      findUnique: vi.fn().mockResolvedValue({ marketId: "market-1" }),
    },
    referralProgram: { findMany: vi.fn(), findFirst: vi.fn() },
    referralCode: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    attributionTouch: {
      upsert: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    growthExperiment: { findFirst: vi.fn() },
    experimentAssignment: { findUnique: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(async (callback) => callback(db)),
    $queryRawUnsafe: vi.fn(),
    referral: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    referralTransition: { findUnique: vi.fn(), create: vi.fn() },
    growthEvent: { create: vi.fn() },
    growthRiskAssessment: { create: vi.fn() },
    financialCreditGrant: { create: vi.fn() },
    financialLedgerEntry: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    growthReward: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    challengeProgressEvent: { findUnique: vi.fn(), create: vi.fn() },
    growthChallenge: { findFirst: vi.fn() },
    challengeProgress: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    ...overrides,
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const abuse = { consume: vi.fn().mockResolvedValue({ allowed: true }) };
  return {
    db,
    permissions,
    audit,
    abuse,
    service: new GrowthService(
      db as never,
      permissions as never,
      audit as never,
      abuse as never,
      new GrowthEngine(new GlobalizationEngine()),
      new GlobalizationEngine(),
    ),
  };
}
describe("GrowthService security and exactly-once writes", () => {
  it("scopes program reads to the authorized tenant", async () => {
    const { service, db, permissions } = setup();
    (db.referralProgram.findMany as ReturnType<typeof vi.fn>).mockResolvedValue(
      [],
    );
    await service.programs(user, "tenant-a");
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "tenant-a",
      "growth:read",
    );
    expect(db.referralProgram.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { businessId: "tenant-a" } }),
    );
  });
  it("returns a generic response for revoked and expired referral codes", async () => {
    const { service, db } = setup();
    (db.referralCode.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      code: "ABC123",
      revokedAt: new Date(),
      expiresAt: null,
      usageLimit: null,
      usageCount: 0,
      program: { status: "ACTIVE" },
    });
    await expect(service.resolveCode("abc123", "ip-hash")).rejects.toThrow(
      "Referral unavailable",
    );
  });
  it("rate limits code enumeration without disclosing existence", async () => {
    const { service, abuse } = setup();
    (abuse.consume as ReturnType<typeof vi.fn>).mockResolvedValue({
      allowed: false,
    });
    await expect(service.resolveCode("abc123", "ip-hash")).rejects.toThrow(
      "Referral unavailable",
    );
  });
  it("prevents cross-tenant code use", async () => {
    const { service, db } = setup();
    (db.referralCode.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      null,
    );
    await expect(
      service.createReferral(user, "tenant-b", {
        code: "ABC123",
        referredType: "USER",
        referredId: "u2",
        idempotencyKey: "evt",
      }),
    ).rejects.toThrow("Referral unavailable");
    expect(db.referralCode.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ businessId: "tenant-b" }),
      }),
    );
  });
  it("makes challenge progress replay-safe", async () => {
    const { service, db } = setup();
    (
      db.growthChallenge.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ id: "c", target: 3 });
    (
      db.challengeProgressEvent.findUnique as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ progressId: "p" });
    (
      db.challengeProgress.findUnique as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ id: "p", progress: 1 });
    expect(
      await service.progressChallenge(
        user,
        "tenant",
        "c",
        "subject",
        "event-1",
        1,
      ),
    ).toMatchObject({ progress: 1 });
    expect(db.challengeProgress.upsert).not.toHaveBeenCalled();
  });
  it("keeps an existing experiment assignment after weights change", async () => {
    const { service, db } = setup();
    (
      db.growthExperiment.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      id: "e",
      variants: [{ id: "v", key: "offer", weight: 1 }],
    });
    (
      db.experimentAssignment.findUnique as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ id: "a", variantId: "old" });
    expect(
      await service.assignExperiment(user, "tenant", "e", "subject"),
    ).toMatchObject({ variantId: "old" });
    expect(db.experimentAssignment.create).not.toHaveBeenCalled();
  });
  it("records reward reversal as a negative immutable ledger event", async () => {
    const { service, db } = setup();
    (
      db.financialLedgerEntry.findUnique as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    (db.growthReward.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "reward",
      businessId: "tenant",
      referralId: "ref",
      status: "GRANTED",
      ledgerEntryId: "ledger",
      amountMinor: 500n,
      currency: "USD",
    });
    (
      db.financialLedgerEntry.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ id: "ledger" });
    (db.growthReward.update as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "reward",
      status: "REVERSED",
    });
    await service.reverseReward(
      user,
      "tenant",
      "reward",
      "booking refunded",
      "reverse-1",
    );
    expect(db.financialLedgerEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "REVERSAL",
        amountMinor: -500n,
        reversalOfId: "ledger",
      }),
    });
    expect(db.referral.update).toHaveBeenCalledWith({
      where: { id: "ref" },
      data: { state: "REVERSED" },
    });
  });
});

describe("attribution touch integrity", () => {
  const input = {
    touchId: "touch-a",
    anonymousId: "visitor-a",
    source: "SOCIAL",
    model: "LAST_TOUCH",
    utm: { utm_campaign: "launch" },
  };
  it("creates a scoped touch with normalized fields", async () => {
    const { service, db } = setup();
    db.attributionTouch.findUnique.mockResolvedValue(null);
    await service.recordAttribution(user, "tenant-a", input);
    expect(db.attributionTouch.create).toHaveBeenCalledWith({
      data: {
        businessId: "tenant-a",
        marketId: "market-1",
        ...input,
        subjectId: null,
      },
    });
  });
  it("returns an identical replay without creating another touch", async () => {
    const { service, db } = setup();
    const previous = { ...input, subjectId: null, id: "existing" };
    db.attributionTouch.findUnique.mockResolvedValue(previous);
    await expect(
      service.recordAttribution(user, "tenant-a", input),
    ).resolves.toEqual(previous);
    expect(db.attributionTouch.create).not.toHaveBeenCalled();
  });
  it("rejects changed campaign, source, model or visitor on replay", async () => {
    const { service, db } = setup();
    db.attributionTouch.findUnique.mockResolvedValue({
      ...input,
      subjectId: null,
    });
    for (const change of [
      { source: "PAID" },
      { model: "FIRST_TOUCH" },
      { anonymousId: "visitor-b" },
      { utm: { utm_campaign: "other" } },
    ]) {
      await expect(
        service.recordAttribution(user, "tenant-a", { ...input, ...change }),
      ).rejects.toThrow("replay mismatch");
    }
    expect(db.attributionTouch.create).not.toHaveBeenCalled();
  });
  it("does not overwrite an existing subject link on anonymous replay", async () => {
    const { service, db } = setup();
    const previous = { ...input, subjectId: "subject-a" };
    db.attributionTouch.findUnique.mockResolvedValue(previous);
    await expect(
      service.recordAttribution(user, "tenant-a", input),
    ).resolves.toEqual(previous);
    await expect(
      service.recordAttribution(user, "tenant-a", {
        ...input,
        subjectId: "subject-b",
      }),
    ).rejects.toThrow("replay mismatch");
    expect(db.attributionTouch.create).not.toHaveBeenCalled();
  });
  it("rejects invalid source and unrestricted campaign metadata before storage", async () => {
    const { service, db } = setup();
    const changes: Partial<AttributionTouchInput>[] = [
      { touchId: " " },
      { source: "invalid" },
      { utm: { email: "person@example.test" } },
      { utm: { utm_campaign: "https://example.test/path" } },
    ];
    for (const change of changes) {
      await expect(
        service.recordAttribution(user, "tenant-a", { ...input, ...change }),
      ).rejects.toThrow("Invalid attribution touch");
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("referral redemption integrity", () => {
  const input = {
    code: "ABC123",
    referredType: "USER",
    referredId: "customer",
    idempotencyKey: "redemption",
  };
  const activeCode = () => ({
    id: "code",
    code: "ABC123",
    marketId: "market-1",
    programId: "program",
    ownerId: "referrer",
    ownerType: "USER",
    usageLimit: 1,
    usageCount: 0,
    revokedAt: null,
    expiresAt: null,
    program: {
      businessId: "tenant",
      marketId: "market-1",
      status: "ACTIVE",
      versions: [{ id: "version", qualificationRules: {}, rewardRules: {} }],
    },
  });

  it("reserves the remaining code use before creating a referral", async () => {
    const { service, db } = setup();
    db.referral.findUnique.mockResolvedValue(null);
    db.referralCode.findFirst.mockResolvedValue(activeCode());
    db.referralCode.updateMany.mockResolvedValue({ count: 1 });
    db.referral.create.mockResolvedValue({ id: "referral" });
    await service.createReferral(user, "tenant", input);
    expect(db.referralCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: "tenant",
          usageCount: 0,
          usageLimit: { equals: 1, gt: 0 },
          revokedAt: null,
        }),
        data: { usageCount: { increment: 1 } },
      }),
    );
    expect(db.referralCode.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      db.referral.create.mock.invocationCallOrder[0]!,
    );
  });

  it("rejects a lost reservation before creating a referral", async () => {
    const { service, db } = setup();
    db.referral.findUnique.mockResolvedValue(null);
    db.referralCode.findFirst.mockResolvedValue(activeCode());
    db.referralCode.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.createReferral(user, "tenant", input)).rejects.toThrow(
      "Referral code no longer available",
    );
    expect(db.referral.create).not.toHaveBeenCalled();
  });

  it("rejects expired, exhausted and inactive codes", async () => {
    const { service, db } = setup();
    db.referral.findUnique.mockResolvedValue(null);
    for (const code of [
      { ...activeCode(), expiresAt: new Date("2020-01-01") },
      { ...activeCode(), usageCount: 1 },
      {
        ...activeCode(),
        program: { ...activeCode().program, status: "SCHEDULED" },
      },
    ]) {
      db.referralCode.findFirst.mockResolvedValue(code);
      await expect(
        service.createReferral(user, "tenant", input),
      ).rejects.toThrow();
    }
    expect(db.referralCode.updateMany).not.toHaveBeenCalled();
    expect(db.referral.create).not.toHaveBeenCalled();
  });

  it("returns the original receipt without reserving another use", async () => {
    const { service, db } = setup();
    const receipt = {
      id: "referral",
      referredType: "USER",
      referredId: "customer",
      anonymousId: null,
    };
    db.referral.findUnique.mockResolvedValue({
      ...receipt,
      referralCode: { code: "ABC123" },
    });
    await expect(
      service.createReferral(user, "tenant", input),
    ).resolves.toEqual(receipt);
    expect(db.referralCode.findFirst).not.toHaveBeenCalled();
    expect(db.referralCode.updateMany).not.toHaveBeenCalled();
  });

  it("rejects altered identities on replay", async () => {
    const { service, db } = setup();
    db.referral.findUnique.mockResolvedValue({
      referredType: "USER",
      referredId: "other-customer",
      anonymousId: null,
      referralCode: { code: "ABC123" },
    });
    await expect(service.createReferral(user, "tenant", input)).rejects.toThrow(
      "Referral replay mismatch",
    );
    expect(db.referralCode.updateMany).not.toHaveBeenCalled();
  });
});

describe("referral credit reward receipt integrity", () => {
  const input = {
    beneficiaryType: "USER",
    beneficiaryId: "customer",
    ruleKey: "welcome-credit",
    amountMinor: 1000n,
    currency: "TRY",
    idempotencyKey: "reward-event",
  };
  const referral = {
    id: "referral",
    state: "CONVERTED",
    referrerType: "USER",
    referrerId: "owner",
    referredType: "USER",
    referredId: "customer",
  };
  const receipt = {
    ...input,
    id: "reward",
    referralId: "referral",
    type: "CREDIT",
    expiresAt: null,
    status: "GRANTED",
  };

  it("returns an exact replay without issuing another credit or audit", async () => {
    const { service, db, audit } = setup();
    db.growthReward.findUnique.mockResolvedValue(receipt);
    await expect(
      service.grantReward(user, "tenant", "referral", input),
    ).resolves.toEqual(receipt);
    expect(db.financialCreditGrant.create).not.toHaveBeenCalled();
    expect(db.financialLedgerEntry.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("rejects changed amounts, currencies, rules and referral identities on replay", async () => {
    const { service, db } = setup();
    db.growthReward.findUnique.mockResolvedValue(receipt);
    for (const change of [
      { amountMinor: 2000n },
      { currency: "USD" },
      { ruleKey: "other-rule" },
      { beneficiaryId: "other-user" },
    ]) {
      await expect(
        service.grantReward(user, "tenant", "referral", {
          ...input,
          ...change,
        }),
      ).rejects.toThrow("Reward replay mismatch");
    }
    await expect(
      service.grantReward(user, "tenant", "other-referral", input),
    ).rejects.toThrow("Reward replay mismatch");
    expect(db.financialCreditGrant.create).not.toHaveBeenCalled();
  });

  it("rejects rewards to unrelated beneficiaries", async () => {
    const { service, db } = setup();
    db.growthReward.findUnique.mockResolvedValue(null);
    db.referral.findFirst.mockResolvedValue(referral);
    await expect(
      service.grantReward(user, "tenant", "referral", {
        ...input,
        beneficiaryId: "stranger",
      }),
    ).rejects.toThrow("Reward beneficiary is not a referral participant");
    expect(db.financialCreditGrant.create).not.toHaveBeenCalled();
  });

  it("rejects unowned credits and out-of-range amounts before persistence", async () => {
    const { service, db } = setup();
    for (const change of [
      { beneficiaryType: "BUSINESS" },
      { amountMinor: 9223372036854775808n },
      { amountMinor: 0n },
    ]) {
      await expect(
        service.grantReward(user, "tenant", "referral", {
          ...input,
          ...change,
        }),
      ).rejects.toThrow("Invalid credit reward");
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a second grant for the same beneficiary and rule under another event", async () => {
    const { service, db } = setup();
    db.growthReward.findUnique.mockResolvedValue(null);
    db.referral.findFirst.mockResolvedValue(referral);
    db.growthReward.findFirst.mockResolvedValue({ id: "existing" });
    await expect(
      service.grantReward(user, "tenant", "referral", input),
    ).rejects.toThrow("Reward rule already used");
    expect(db.financialCreditGrant.create).not.toHaveBeenCalled();
  });

  it("issues a participant-bound credit and matching ledger receipt", async () => {
    const { service, db } = setup();
    db.growthReward.findUnique.mockResolvedValue(null);
    db.growthReward.findFirst.mockResolvedValue(null);
    db.referral.findFirst.mockResolvedValue(referral);
    db.financialCreditGrant.create.mockResolvedValue({ id: "credit" });
    db.financialLedgerEntry.create.mockResolvedValue({ id: "ledger" });
    db.growthReward.create.mockResolvedValue(receipt);
    await expect(
      service.grantReward(user, "tenant", "referral", input),
    ).resolves.toEqual(receipt);
    expect(db.financialCreditGrant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: "tenant",
        userId: "customer",
        amountMinor: 1000n,
        currency: "TRY",
        sourceId: "referral",
      }),
    });
    expect(db.growthReward.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creditGrantId: "credit",
        ledgerEntryId: "ledger",
        beneficiaryId: "customer",
      }),
    });
  });
});

describe("booking creation cohort evidence", () => {
  it("reports disjoint observed booking outcomes, not attributed conversions", async () => {
    const { service, db, permissions } = setup();
    db.$queryRawUnsafe.mockResolvedValue([
      {
        total: 10n,
        completed: 4n,
        cancelled: 2n,
        noShow: 1n,
        open: 3n,
        unresolved: 0n,
      },
    ]);
    const result = await service.bookingCohortSummary(user, "tenant");
    expect(result).toMatchObject({
      metric: "CREATED_BOOKING_COHORT_CURRENT_OUTCOME",
      total: "10",
      completed: "4",
      cancelled: "2",
      noShow: "1",
      open: "3",
      unresolved: "0",
      dataState: "OBSERVED",
      channelAttribution: "NOT_VERIFIED",
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "tenant",
      "growth:read",
    );
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('"businessId" = $1 AND "createdAt" >= $2'),
      "tenant",
      expect.any(Date),
      expect.any(Date),
    );
    expect(result).not.toHaveProperty("conversionRate");
    expect(result).not.toHaveProperty("revenue");
  });

  it("distinguishes an empty cohort from a measured conversion rate", async () => {
    const { service, db } = setup();
    db.$queryRawUnsafe.mockResolvedValue([
      {
        total: 0n,
        completed: 0n,
        cancelled: 0n,
        noShow: 0n,
        open: 0n,
        unresolved: 0n,
      },
    ]);
    expect(await service.bookingCohortSummary(user, "tenant")).toMatchObject({
      total: "0",
      dataState: "NO_OBSERVED_BOOKINGS",
      channelAttribution: "NOT_VERIFIED",
    });
  });

  it("flags unresolved terminal booking evidence", async () => {
    const { service, db } = setup();
    db.$queryRawUnsafe.mockResolvedValue([
      {
        total: 2n,
        completed: 1n,
        cancelled: 0n,
        noShow: 0n,
        open: 0n,
        unresolved: 1n,
      },
    ]);
    expect(await service.bookingCohortSummary(user, "tenant")).toMatchObject({
      completed: "1",
      unresolved: "1",
      dataState: "REVIEW_REQUIRED",
    });
  });

  it("rejects inconsistent outcome counts instead of returning misleading metrics", async () => {
    const { service, db } = setup();
    db.$queryRawUnsafe.mockResolvedValue([
      {
        total: 1n,
        completed: 2n,
        cancelled: 0n,
        noShow: 0n,
        open: 0n,
        unresolved: 0n,
      },
    ]);
    await expect(service.bookingCohortSummary(user, "tenant")).rejects.toThrow(
      "Booking cohort counts inconsistent",
    );
  });

  it("denies access before querying a foreign tenant cohort", async () => {
    const { service, db, permissions } = setup();
    permissions.assertBusinessAccess.mockRejectedValue(new Error("Denied"));
    await expect(service.bookingCohortSummary(user, "other")).rejects.toThrow(
      "Denied",
    );
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });
});
