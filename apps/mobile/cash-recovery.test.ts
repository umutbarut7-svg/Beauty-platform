import { describe, expect, it, vi } from "vitest";
import {
  cancelRecovery,
  executeRecovery,
  parseRecovery,
  prepareRecovery,
  readCashRecovery,
} from "./cash-recovery";
const row = {
  id: "operation",
  businessId: "a",
  actorId: "operator",
  requestId: "key",
  command: { kind: "open", amountMinor: "100" },
  status: "PREPARED",
  createdAt: "2026-12-09T10:00:00Z",
};
describe("cash recovery client", () => {
  it("reloads a pending operation without executing it", async () => {
    const request = vi.fn().mockResolvedValue({
      businessId: "a",
      actorId: "operator",
      operation: row,
      blockedByOtherDomain: false,
      completed: [],
    });
    await expect(
      readCashRecovery({ request }, "a", "operator"),
    ).resolves.toMatchObject({
      pending: { id: "operation", status: "PREPARED" },
      completed: [],
    });
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/cash-recovery",
    );
  });
  it("shows completed operations without reexecuting and rejects conflicting status", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "a",
        actorId: "operator",
        operation: null,
        blockedByOtherDomain: false,
        completed: [{ ...row, status: "COMPLETED" }],
      })
      .mockResolvedValueOnce({
        businessId: "a",
        actorId: "operator",
        operation: row,
        blockedByOtherDomain: false,
        completed: [{ ...row, status: "COMPLETED" }],
      });
    await expect(
      readCashRecovery({ request }, "a", "operator"),
    ).resolves.toMatchObject({
      pending: null,
      completed: [{ id: "operation", status: "COMPLETED" }],
    });
    await expect(
      readCashRecovery({ request }, "a", "operator"),
    ).rejects.toThrow("pending status");
    expect(request.mock.calls).toEqual(
      Array(2).fill(["/businesses/a/financial/cash-recovery"]),
    );
  });
  it("rejects a different actor, tenant or malformed command", () => {
    expect(() => parseRecovery(row, "b", "operator")).toThrow();
    expect(() => parseRecovery(row, "a", "foreign")).toThrow();
    expect(() =>
      parseRecovery(
        { ...row, command: { ...row.command, route: "/other" } },
        "a",
        "operator",
      ),
    ).toThrow();
  });
  it("prepares then executes only the same durable operation", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...row, status: "COMPLETED" });
    const prepared = await prepareRecovery(
      { request },
      "a",
      "operator",
      "key",
      { kind: "open", amountMinor: "100" },
    );
    await executeRecovery({ request }, "a", "operator", prepared);
    expect(request.mock.calls).toEqual([
      [
        "/businesses/a/financial/cash-recovery",
        "POST",
        { requestId: "key", command: row.command },
      ],
      ["/businesses/a/financial/cash-recovery/operation/execute", "POST"],
    ]);
  });
  it("never cancels a dispatched operation or retries automatically", async () => {
    const request = vi.fn().mockRejectedValue(new Error("network"));
    const dispatched = parseRecovery(
      { ...row, status: "DISPATCHED" },
      "a",
      "operator",
    );
    await expect(
      cancelRecovery({ request }, "a", "operator", dispatched),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await expect(
      executeRecovery({ request }, "a", "operator", dispatched),
    ).rejects.toThrow("network");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
