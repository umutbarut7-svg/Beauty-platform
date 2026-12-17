import { expect, it, vi } from "vitest";
import {
  executeRecovery,
  parseRecovery,
  readCashRecovery,
} from "./finance/cash-recovery.js";
const row = {
  businessId: "shop",
  actorId: "actor",
  requestId: "req",
  id: "op",
  command: { kind: "open" as const, amountMinor: "100" },
  status: "COMPLETED" as const,
  createdAt: "2026-01-01T00:00:00Z",
};
it("rejects coerced recovery statuses", () => {
  expect(() =>
    parseRecovery({ ...row, status: ["PREPARED"] }, "shop", "actor"),
  ).toThrow();
});
it.each(["PREPARED", "DISPATCHED", "COMPLETED"] as const)(
  "rejects a reused request key across %s records",
  async (status) => {
    const other = { ...row, id: "other", status };
    const request = vi
      .fn()
      .mockResolvedValue({
        businessId: "shop",
        actorId: "actor",
        operation: status === "COMPLETED" ? null : other,
        completed: status === "COMPLETED" ? [row, other] : [row],
        blockedByOtherDomain: false,
      });
    await expect(
      readCashRecovery({ request }, "shop", "actor"),
    ).rejects.toThrow();
  },
);
it.each(["COMPLETED", "CANCELLED"] as const)(
  "does not send a %s operation",
  async (status) => {
    const request = vi.fn();
    await expect(
      executeRecovery({ request }, "shop", "actor", { ...row, status }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  },
);
it.each(["PREPARED", "DISPATCHED"] as const)(
  "accepts a matching receipt for %s",
  async (status) => {
    const request = vi.fn().mockResolvedValue(row);
    await executeRecovery({ request }, "shop", "actor", { ...row, status });
    expect(request).toHaveBeenCalledTimes(1);
  },
);
