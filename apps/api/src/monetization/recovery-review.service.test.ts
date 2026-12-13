import { describe, expect, it, vi } from "vitest";
import { RecoveryReviewService } from "./recovery-review.service.js";
const user = {
  id: "admin",
  email: "admin@example.test",
  role: "BUSINESS_OWNER" as const,
};
const row = {
  id: "operation",
  businessId: "a",
  actorId: "operator",
  domain: "SALES",
  status: "PREPARED",
  command: { kind: "staff-payment", reference: "private" },
  createdAt: new Date(),
  updatedAt: new Date(),
};
function fixture() {
  const journal = {
    findFirst: vi.fn().mockResolvedValue(row),
    findMany: vi.fn().mockResolvedValue([row]),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const audit = vi.fn().mockResolvedValue({});
  const db = {
    cashRecoveryOperation: journal,
    auditLog: { create: audit },
    $queryRawUnsafe: vi.fn(),
    cashShift: { findFirst: vi.fn() },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  return {
    journal,
    audit,
    db,
    permissions,
    service: new RecoveryReviewService(db as never, permissions as never),
  };
}
describe("supervisory financial recovery", () => {
  it("requires financial and member administration and returns minimal scoped metadata", async () => {
    const { service, journal, permissions, db } = fixture();
    const result = await service.queue(user, "a");
    expect(permissions.assertBusinessAccess.mock.calls).toEqual([
      [user, "a", "financial:manage", db],
      [user, "a", "member:manage", db],
    ]);
    expect(journal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { businessId: "a", status: { in: ["PREPARED", "DISPATCHED"] } },
      }),
    );
    expect(result.items[0]).toMatchObject({
      kind: "staff-payment",
      actorId: "operator",
    });
    expect(result.items[0]).not.toHaveProperty("command");
    expect(JSON.stringify(result)).not.toContain("private");
  });
  it("rejects missing supervisory permission before reading or writing", async () => {
    const { service, journal, permissions } = fixture();
    permissions.assertBusinessAccess
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Denied"));
    await expect(
      service.cancelPrepared(user, "a", "operation", "OPERATOR_UNAVAILABLE"),
    ).rejects.toThrow("Denied");
    expect(journal.findFirst).not.toHaveBeenCalled();
    expect(journal.updateMany).not.toHaveBeenCalled();
  });
  it("cancels only a never-dispatched operation with a scoped audit record", async () => {
    const { service, journal, audit } = fixture();
    await expect(
      service.cancelPrepared(user, "a", "operation", "OPERATOR_UNAVAILABLE"),
    ).resolves.toMatchObject({ status: "CANCELLED" });
    expect(journal.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { businessId: "a", id: "operation", status: "PREPARED" },
      data: { status: "CANCELLED" },
    });
    expect(audit).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: "a",
        actorId: "admin",
        resourceId: "operation",
        result: "SUCCEEDED",
        metadata: {
          originalActorId: "operator",
          domain: "SALES",
          reason: "OPERATOR_UNAVAILABLE",
        },
      }),
    });
  });
  it("does not cancel dispatched work or a concurrent dispatch", async () => {
    const { service, journal, audit } = fixture();
    journal.findFirst.mockResolvedValueOnce({ ...row, status: "DISPATCHED" });
    await expect(
      service.cancelPrepared(user, "a", "operation", "ENTRY_CORRECTION"),
    ).rejects.toThrow("cannot cancel");
    expect(journal.updateMany).not.toHaveBeenCalled();
    journal.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.cancelPrepared(user, "a", "operation", "ENTRY_CORRECTION"),
    ).rejects.toThrow("changed");
    expect(audit).not.toHaveBeenCalled();
  });
  it("rejects foreign operation or cursor", async () => {
    const { service, journal } = fixture();
    journal.findFirst.mockResolvedValue(null);
    await expect(service.queue(user, "b", "operation")).rejects.toThrow(
      "cursor not found",
    );
    await expect(
      service.cancelPrepared(user, "b", "operation", "ENTRY_CORRECTION"),
    ).rejects.toThrow("not found");
    expect(journal.findMany).not.toHaveBeenCalled();
    expect(journal.updateMany).not.toHaveBeenCalled();
  });
});

describe("evidence-based supervisory resolution", () => {
  const dispatched = {
    ...row,
    domain: "CASH",
    status: "DISPATCHED",
    requestId: "req",
    command: { kind: "open", amountMinor: "250" },
  };
  it("does not unlock on absent or mismatched evidence", async () => {
    const { service, journal, db, audit } = fixture();
    journal.findFirst.mockResolvedValue(dispatched);
    db.cashShift.findFirst.mockResolvedValue(null);
    await expect(
      service.inspect(user, "a", "operation"),
    ).resolves.toMatchObject({ status: "NOT_FOUND", resultId: null });
    await expect(
      service.resolveRecorded(user, "a", "operation", "shift"),
    ).rejects.toThrow("positive evidence");
    expect(journal.updateMany).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
  it("rechecks exact evidence and completes only the journal with audit", async () => {
    const { service, journal, db, audit } = fixture();
    journal.findFirst.mockResolvedValue(dispatched);
    db.cashShift.findFirst.mockResolvedValue({
      id: "shift",
      openedAt: new Date(dispatched.createdAt.getTime() + 1000),
      openedById: "operator",
      currency: "TRY",
      openingMinor: 250n,
    });
    await expect(
      service.resolveRecorded(user, "a", "operation", "wrong"),
    ).rejects.toThrow("positive evidence");
    await expect(
      service.resolveRecorded(user, "a", "operation", "shift"),
    ).resolves.toMatchObject({
      status: "COMPLETED",
      resultId: "shift",
      source: "INTERNAL_RECORDS_ONLY",
    });
    expect(journal.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { businessId: "a", id: "operation", status: "DISPATCHED" },
      data: { status: "COMPLETED", resultId: "shift" },
    });
    expect(audit).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "admin",
        action: "FINANCIAL_RECOVERY_CONFIRMED_RECORDED",
        resourceId: "operation",
      }),
    });
  });
});
