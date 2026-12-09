import { describe, it, expect, vi } from "vitest";
import {
  parseSalesCommand,
  readSalesRecovery,
  resumeSalesRecovery,
  submitSalesRecovery,
} from "./sales-recovery.js";
const command = {
  kind: "collection" as const,
  saleId: "a",
  retail: false,
  method: "POS" as const,
  amountMinor: "12345",
};
const row = {
  id: "o",
  businessId: "b",
  actorId: "u",
  requestId: "k",
  command,
  status: "DISPATCHED",
  resultId: null,
  createdAt: "2026-12-09T10:00:00Z",
};
const journal = {
  businessId: "b",
  actorId: "u",
  operation: row,
  completed: [],
  blockedByOtherDomain: false,
};
describe("shared sales recovery", () => {
  it("rejects zero collection and invalid product quote", () => {
    expect(() => parseSalesCommand({ ...command, amountMinor: "0" })).toThrow();
    expect(() =>
      parseSalesCommand({
        kind: "ticket",
        appointmentId: null,
        businessCustomerId: null,
        products: [],
      }),
    ).toThrow();
  });
  it("resumes exact durable operation without a new command", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(journal)
      .mockResolvedValueOnce({
        ...row,
        status: "COMPLETED",
        resultId: "entry",
      });
    const state = await readSalesRecovery({ request }, "b", "u");
    await expect(
      resumeSalesRecovery({ request }, "b", "u", state.pending!),
    ).resolves.toMatchObject({ resultId: "entry" });
    expect(request).toHaveBeenLastCalledWith(
      "/businesses/b/financial/sales-recovery/o/execute",
      "POST",
    );
  });
  it("blocks a distinct command while a pending operation exists", async () => {
    const request = vi.fn().mockResolvedValue(journal);
    await expect(
      submitSalesRecovery({ request }, "b", "u", "different", command),
    ).rejects.toThrow("bekleyen");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
