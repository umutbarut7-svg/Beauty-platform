import { describe, expect, it, vi } from "vitest";
import { GovernanceEngine } from "./governance-engine.service.js";
import { GovernanceService } from "./governance.service.js";
const user = {
  id: "actor",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;
function setup() {
  const db = {
    tenantGlobalizationProfile: {
      findUnique: vi.fn().mockResolvedValue({ marketId: "m1" }),
    },
    governancePolicy: {
      upsert: vi.fn().mockResolvedValue({ id: "p", marketId: "m1" }),
    },
    governancePolicyVersion: {
      findFirst: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    governanceEvent: { create: vi.fn(), findUnique: vi.fn() },
    policyEvaluation: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    humanOverride: { upsert: vi.fn() },
    governanceDispute: { upsert: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    governanceAppeal: { create: vi.fn() },
    disputeTransition: { findUnique: vi.fn(), create: vi.fn() },
    consentRecord: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn() },
    privacyRequest: { upsert: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    privacyRequestTransition: { findUnique: vi.fn(), create: vi.fn() },
    enforcementAction: { upsert: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    $queryRawUnsafe: vi.fn(),
    $transaction: vi.fn(async (cb) => cb(db)),
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  return {
    db,
    permissions,
    audit,
    service: new GovernanceService(
      db as never,
      permissions as never,
      audit as never,
      new GovernanceEngine(),
    ),
  };
}
describe("GovernanceService boundaries", () => {
  it("rejects string AI confidence instead of silently bypassing review", async () => {
    const { db, service } = setup();
    await expect(
      service.evaluate(user, "a", "AI", {}, false, "key", {
        confidence: "0.4",
      }),
    ).rejects.toThrow("confidence");
    expect(db.policyEvaluation.create).not.toHaveBeenCalled();
  });
  it("does not allow a tenant policy request to version an existing global policy", async () => {
    const { db, service } = setup();
    db.governancePolicy.upsert.mockResolvedValue({
      id: "p",
      marketId: "m1",
      level: "GLOBAL",
      scope: "AI",
    });
    await expect(
      service.createPolicy(user, "a", {
        key: "p",
        scope: "AI",
        level: "TENANT",
        failMode: "OPEN",
        reason: "test",
        rules: [],
      }),
    ).rejects.toThrow("immutable");
    expect(db.governancePolicyVersion.create).not.toHaveBeenCalled();
  });
  it.each(["GLOBAL", "MARKET"])(
    "prevents tenant owners from publishing %s policies",
    async (level) => {
      const { db, service } = setup();
      await expect(
        service.createPolicy(user, "a", {
          key: "p",
          scope: "AI",
          level,
          failMode: "OPEN",
          reason: "test",
          rules: [],
        }),
      ).rejects.toThrow("platform authorization");
      expect(db.governancePolicy.upsert).not.toHaveBeenCalled();
    },
  );
  it("does not leak another tenant's policy version through replay", async () => {
    const { db, service } = setup();
    db.governanceEvent.findUnique.mockResolvedValue({
      businessId: "other",
      resourceId: "foreign",
      type: "PolicyStatusChanged",
    });
    db.governancePolicyVersion.findFirst.mockResolvedValue(null);
    await expect(
      service.transitionPolicy(
        user,
        "a",
        "foreign",
        "ACTIVE",
        "test",
        "reused",
      ),
    ).rejects.toThrow("not found");
    expect(db.governancePolicyVersion.findUnique).not.toHaveBeenCalled();
  });
  it.each(["ALLOW", "BLOCK"])(
    "applies low-confidence review without weakening %s",
    async (decision) => {
      const { db, service } = setup();
      db.governancePolicyVersion.findMany.mockResolvedValue([
        {
          id: "v",
          version: 1,
          failMode: "OPEN",
          policy: { id: "p", level: "TENANT" },
          rules: [
            {
              key: "known",
              field: "verified",
              operator: "EQUALS",
              value: true,
              decision,
              reasonCode: "KNOWN",
              priority: 1,
            },
          ],
        },
      ]);
      db.policyEvaluation.create.mockImplementation(async ({ data }) => data);
      const result = await service.evaluate(
        user,
        "a",
        "AI",
        { verified: true },
        false,
        "low",
        {
          tenantId: "a",
          model: "m",
          modelVersion: "1",
          promptVersion: "1",
          confidence: 0.4,
        },
      );
      expect(result.decision).toBe(decision === "BLOCK" ? "BLOCK" : "REVIEW");
      if (decision === "ALLOW")
        expect(result.reasonCode).toBe("LOW_CONFIDENCE");
    },
  );
  it("rejects reused privacy transition keys for another resource", async () => {
    const { db, service } = setup();
    db.privacyRequestTransition.findUnique.mockResolvedValue({
      requestId: "other",
    });
    await expect(
      service.transitionPrivacy(user, "a", "r", "APPROVED", "test", "same"),
    ).rejects.toThrow("another privacy request");
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      "privacy:a:r",
    );
    expect(db.privacyRequest.update).not.toHaveBeenCalled();
  });
  it("rejects enforcement linked to another tenant's evaluation", async () => {
    const { db, service } = setup();
    db.policyEvaluation.findFirst.mockResolvedValue(null);
    await expect(
      service.createEnforcement(user, "a", {
        subjectType: "USER",
        subjectId: "u",
        type: "HOLD",
        reasonCodes: ["REVIEW"],
        policyEvaluationId: "foreign",
        idempotencyKey: "key",
      }),
    ).rejects.toThrow("not found");
    expect(db.enforcementAction.upsert).not.toHaveBeenCalled();
  });
  it("authorizes and tenant-scopes policy activation", async () => {
    const { db, permissions, service } = setup();
    db.governanceEvent.findUnique.mockResolvedValue(null);
    db.governancePolicyVersion.findFirst.mockResolvedValue({
      id: "v",
      policyId: "p",
      status: "APPROVED",
      policy: { businessId: "a", marketId: "m1", level: "TENANT" },
    });
    db.governancePolicyVersion.update.mockResolvedValue({
      id: "v",
      status: "ACTIVE",
    });
    await service.transitionPolicy(
      user,
      "a",
      "v",
      "ACTIVE",
      "approved",
      "event-1",
    );
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "a",
      "governance:activate",
    );
    expect(db.governancePolicyVersion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "v", policy: { businessId: "a" } },
      }),
    );
  });
  it("returns an idempotent evaluation replay", async () => {
    const { db, service } = setup();
    db.policyEvaluation.findUnique.mockResolvedValue({
      id: "existing",
      decision: "ALLOW",
    });
    expect(
      await service.evaluate(user, "a", "AI", {}, true, "same"),
    ).toMatchObject({ id: "existing" });
    expect(db.governancePolicyVersion.findMany).not.toHaveBeenCalled();
  });
  it("rejects cross-tenant override lookup", async () => {
    const { db, service } = setup();
    db.policyEvaluation.findFirst.mockResolvedValue(null);
    await expect(
      service.override(
        user,
        "tenant-b",
        "evaluation-a",
        "ALLOW",
        "reason",
        "key",
      ),
    ).rejects.toThrow("not found");
    expect(db.policyEvaluation.findFirst).toHaveBeenCalledWith({
      where: { id: "evaluation-a", businessId: "tenant-b" },
    });
  });
  it("records consent withdrawal as a new immutable record", async () => {
    const { db, service } = setup();
    db.consentRecord.findUnique.mockResolvedValue(null);
    db.consentRecord.create.mockResolvedValue({
      id: "c",
      marketId: "m1",
      subjectId: "u",
      purpose: "MARKETING",
      noticeVersion: "2",
      status: "WITHDRAWN",
      actorId: user.id,
    });
    await service.recordConsent(user, "a", {
      subjectId: "u",
      purpose: "MARKETING",
      noticeVersion: "2",
      status: "WITHDRAWN",
      idempotencyKey: "withdraw-1",
    });
    expect(db.consentRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: "WITHDRAWN",
        withdrawnAt: expect.any(Date),
        grantedAt: null,
        businessId: "a",
      }),
    });
  });
  it("denies consent when the latest record is a withdrawal", async () => {
    const { db, service } = setup();
    db.consentRecord.findMany.mockResolvedValue([
      {
        businessId: "a",
        marketId: "m1",
        subjectId: "u",
        purpose: "MARKETING",
        noticeVersion: "2",
        status: "WITHDRAWN",
        grantedAt: null,
        withdrawnAt: new Date(),
        createdAt: new Date(),
      },
    ]);
    expect(await service.hasCurrentConsent("a", "u", "MARKETING", "2")).toBe(
      false,
    );
  });
  it("rejects consent replay belonging to another subject", async () => {
    const { db, service } = setup();
    db.consentRecord.findUnique.mockResolvedValue({
      marketId: "m1",
      subjectId: "other",
      purpose: "MARKETING",
      noticeVersion: "2",
      status: "GRANTED",
      actorId: user.id,
    });
    await expect(
      service.recordConsent(user, "a", {
        subjectId: "u",
        purpose: "MARKETING",
        noticeVersion: "2",
        status: "GRANTED",
        idempotencyKey: "same",
      }),
    ).rejects.toThrow("Consent idempotency conflict");
  });
  it("prevents invalid dispute transitions", async () => {
    const { db, service } = setup();
    db.disputeTransition.findUnique.mockResolvedValue(null);
    db.governanceDispute.findFirst.mockResolvedValue({
      id: "d",
      state: "CLOSED",
    });
    await expect(
      service.transitionDispute(user, "a", "d", "APPEAL", "late", "event"),
    ).rejects.toThrow("Invalid dispute transition");
  });
  it("makes privacy transitions replay safe", async () => {
    const { db, service } = setup();
    db.privacyRequestTransition.findUnique.mockResolvedValue({
      requestId: "r",
      businessId: "a",
      toState: "APPROVED",
      reason: "ok",
      actorId: user.id,
      idempotencyKey: "same",
    });
    db.privacyRequest.findFirst.mockResolvedValue({
      id: "r",
      state: "IN_REVIEW",
    });
    expect(
      await service.transitionPrivacy(user, "a", "r", "APPROVED", "ok", "same"),
    ).toMatchObject({ id: "r" });
    expect(db.privacyRequestTransition.create).not.toHaveBeenCalled();
  });
});

describe("consent lifecycle across market changes", () => {
  const input = {
    subjectId: "u",
    purpose: "MARKETING",
    noticeVersion: "2",
    status: "WITHDRAWN",
    idempotencyKey: "withdrawal",
  };
  const grant = {
    businessId: "a",
    marketId: "m1",
    subjectId: "u",
    purpose: "MARKETING",
    noticeVersion: "2",
    status: "GRANTED",
    grantedAt: new Date("2026-11-01T00:00:00Z"),
    withdrawnAt: null,
    createdAt: new Date("2026-11-01T00:00:00Z"),
  };

  it("does not revive an old grant after a later withdrawal in another market", async () => {
    const { db, service } = setup();
    db.consentRecord.findMany.mockResolvedValue([
      {
        ...grant,
        marketId: "m2",
        status: "WITHDRAWN",
        grantedAt: null,
        withdrawnAt: new Date("2026-11-02T00:00:00Z"),
        createdAt: new Date("2026-11-02T00:00:00Z"),
      },
      grant,
    ]);
    expect(await service.hasCurrentConsent("a", "u", "MARKETING", "2")).toBe(
      false,
    );
    expect(db.consentRecord.findMany).toHaveBeenCalledWith({
      where: { businessId: "a", subjectId: "u", purpose: "MARKETING" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 2,
    });
  });

  it("does not transfer a grant from another market", async () => {
    const { db, service } = setup();
    db.consentRecord.findMany.mockResolvedValue([{ ...grant, marketId: "m2" }]);
    expect(await service.hasCurrentConsent("a", "u", "MARKETING", "2")).toBe(
      false,
    );
  });

  it("permits a current matching grant", async () => {
    const { db, service } = setup();
    db.consentRecord.findMany.mockResolvedValue([grant]);
    expect(await service.hasCurrentConsent("a", "u", "MARKETING", "2")).toBe(
      true,
    );
  });

  it("returns an exact historical withdrawal retry without recording a new event", async () => {
    const { db, service } = setup();
    const record = {
      ...input,
      businessId: "a",
      marketId: "m2",
      actorId: user.id,
    };
    db.consentRecord.findUnique.mockResolvedValue(record);
    await expect(service.recordConsent(user, "a", input)).resolves.toEqual(
      record,
    );
    expect(db.consentRecord.create).not.toHaveBeenCalled();
    expect(db.tenantGlobalizationProfile.findUnique).not.toHaveBeenCalled();
  });

  it("locks the consent scope before creating a new withdrawal", async () => {
    const { db, service } = setup();
    db.consentRecord.findUnique.mockResolvedValue(null);
    await service.recordConsent(user, "a", input);
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      JSON.stringify(["consent-scope", "a", "u", "MARKETING"]),
    );
    expect(db.$queryRawUnsafe.mock.invocationCallOrder[1]).toBeLessThan(
      db.consentRecord.create.mock.invocationCallOrder[0]!,
    );
  });

  it("rejects missing purpose or notice version before storage", async () => {
    const { db, service } = setup();
    for (const change of [{ purpose: " " }, { noticeVersion: "" }]) {
      await expect(
        service.recordConsent(user, "a", { ...input, ...change }),
      ).rejects.toThrow("Invalid consent record");
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
