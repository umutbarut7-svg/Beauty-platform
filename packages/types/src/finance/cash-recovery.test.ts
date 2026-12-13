import { describe, it, expect, vi } from "vitest";
import {
  parseRecoveryCommand,
  readCashRecovery,
  prepareRecovery,
  executeRecovery,
  cancelRecovery,
} from "./cash-recovery.js";
const command = {
  kind: "movement" as const,
  shiftId: "s",
  direction: "IN" as const,
  amountMinor: "12550",
  reason: "Float",
};
const row = {
  id: "o",
  businessId: "b",
  actorId: "u",
  requestId: "key",
  command,
  status: "PREPARED",
  createdAt: "2026-12-09T10:00:00.000Z",
};
describe("shared cash recovery", () => {
  it("rejects malformed and foreign commands", async () => {
    expect(() =>
      parseRecoveryCommand({ ...command, amountMinor: "0" }),
    ).toThrow();
    expect(() => parseRecoveryCommand({ ...command, extra: true })).toThrow();
    const request = vi.fn().mockResolvedValue({ ...row, actorId: "other" });
    await expect(
      prepareRecovery({ request }, "b", "u", "key", command),
    ).rejects.toThrow("scope");
  });
  it("recovers a server pending operation without resending physical command", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "b",
        actorId: "u",
        operation: { ...row, status: "DISPATCHED" },
        completed: [],
        blockedByOtherDomain: false,
      })
      .mockResolvedValueOnce({ ...row, status: "COMPLETED" });
    const state = await readCashRecovery({ request }, "b", "u");
    await expect(
      executeRecovery({ request }, "b", "u", state.pending!),
    ).resolves.toBeUndefined();
    expect(request).toHaveBeenLastCalledWith(
      "/businesses/b/financial/cash-recovery/o/execute",
      "POST",
    );
    await expect(
      cancelRecovery({ request }, "b", "u", state.pending!),
    ).rejects.toThrow("undispatched");
  });
  it("fails closed when another domain is pending or receipt is mismatched", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "b",
        actorId: "u",
        operation: null,
        completed: [],
        blockedByOtherDomain: true,
      })
      .mockResolvedValueOnce({
        ...row,
        command: { ...command, amountMinor: "1" },
      });
    expect(
      (await readCashRecovery({ request }, "b", "u")).blockedByOtherDomain,
    ).toBe(true);
    await expect(
      prepareRecovery({ request }, "b", "u", "key", command),
    ).rejects.toThrow("mismatch");
  });
});
