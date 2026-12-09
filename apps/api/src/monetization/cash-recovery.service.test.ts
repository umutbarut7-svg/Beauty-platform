import { describe, expect, it, vi } from "vitest";
import {
  CashRecoveryService,
  parseCashRecoveryCommand,
} from "./cash-recovery.service.js";
const user = {
  id: "actor",
  email: "actor@example.test",
  role: "BUSINESS_OWNER" as const,
};
const row = {
  domain: "CASH",
  id: "operation",
  actorId: user.id,
  businessId: "a",
  requestId: "request",
  command: { kind: "open", amountMinor: "100" },
  status: "PREPARED",
  createdAt: new Date(),
};
function fixture() {
  const journal = {
    findFirst: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn(),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    create: vi.fn().mockResolvedValue(row),
  };
  const db = {
    cashRecoveryOperation: journal,
    business: { findUnique: vi.fn().mockResolvedValue({ currency: "TRY" }) },
    cashShift: { findFirst: vi.fn().mockResolvedValue(null) },
    $queryRawUnsafe: vi.fn(),
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const cash = {
    openCashShift: vi.fn(),
    closeCashShift: vi.fn(),
    moveCashDrawer: vi.fn(),
  };
  return {
    journal,
    cash,
    permissions,
    service: new CashRecoveryService(
      db as never,
      permissions as never,
      cash as never,
    ),
  };
}
describe("durable cash recovery", () => {
  it("rejects arbitrary fields, routes and negative amounts", () => {
    for (const v of [
      { ...row.command, url: "/other" },
      { kind: "open", amountMinor: "-1" },
      { kind: "payment" },
    ])
      expect(() => parseCashRecoveryCommand(v)).toThrow();
  });
  it("prepares a durable command without performing the financial mutation", async () => {
    const { service, journal, cash } = fixture();
    await expect(
      service.prepare(user, "a", "request", row.command),
    ).resolves.toMatchObject({ status: "PREPARED" });
    expect(journal.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        businessId: "a",
        actorId: user.id,
        requestId: "request",
        command: row.command,
      },
    });
    expect(cash.openCashShift).not.toHaveBeenCalled();
  });
  it("replays an existing preparation and rejects conflicting commands", async () => {
    const { service, journal } = fixture();
    journal.findUnique.mockResolvedValue(row);
    await expect(
      service.prepare(user, "a", "request", row.command),
    ).resolves.toMatchObject({ id: "operation" });
    await expect(
      service.prepare(user, "a", "request", {
        kind: "open",
        amountMinor: "101",
      }),
    ).rejects.toThrow("already used");
    expect(journal.create).not.toHaveBeenCalled();
  });
  it("scopes pending and rejects a foreign operation", async () => {
    const { service, journal, cash } = fixture();
    journal.findFirst.mockResolvedValue(null);
    await service.pending(user, "a");
    expect(journal.findFirst).toHaveBeenCalledWith({
      where: {
        businessId: "a",
        actorId: user.id,
        status: { in: ["PREPARED", "DISPATCHED"] },
      },
    });
    await expect(service.execute(user, "b", "operation")).rejects.toThrow(
      "not found",
    );
    expect(cash.openCashShift).not.toHaveBeenCalled();
  });
  it("returns completed recovery history without reexecuting a financial operation", async () => {
    const { service, journal, cash } = fixture();
    journal.findFirst.mockResolvedValue(null);
    journal.findMany.mockResolvedValue([{ ...row, status: "COMPLETED" }]);
    await expect(service.pending(user, "a")).resolves.toMatchObject({
      operation: null,
      completed: [{ id: "operation", status: "COMPLETED" }],
    });
    expect(journal.findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        businessId: "a",
        actorId: user.id,
        domain: "CASH",
        status: "COMPLETED",
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 10,
    });
    expect(cash.openCashShift).not.toHaveBeenCalled();
  });
  it("retains a dispatched hold on failure and reuses the exact opening key", async () => {
    const { service, journal, cash } = fixture();
    journal.findFirst
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...row, status: "DISPATCHED" })
      .mockResolvedValueOnce({ ...row, status: "COMPLETED" });
    cash.openCashShift
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({});
    await expect(service.execute(user, "a", "operation")).rejects.toThrow(
      "network",
    );
    expect(journal.updateMany).toHaveBeenCalledTimes(1);
    await expect(
      service.execute(user, "a", "operation"),
    ).resolves.toMatchObject({ status: "COMPLETED" });
    expect(cash.openCashShift.mock.calls).toEqual(
      Array(2).fill([user, "a", "100", "TRY", "request"]),
    );
  });
  it("never cancels a dispatched operation", async () => {
    const { service, journal } = fixture();
    journal.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.cancelPrepared(user, "a", "operation"),
    ).rejects.toThrow("undispatched");
    expect(journal.updateMany).toHaveBeenCalledWith({
      where: {
        businessId: "a",
        actorId: user.id,
        id: "operation",
        domain: "CASH",
        status: "PREPARED",
      },
      data: { status: "CANCELLED" },
    });
  });
});
