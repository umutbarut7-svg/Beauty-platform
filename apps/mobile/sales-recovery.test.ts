import { describe, expect, it, vi } from "vitest";
import {
  parseSalesRecovery,
  readSalesRecovery,
  submitSalesRecovery,
  cancelSalesRecovery,
} from "./sales-recovery";
const command = {
  kind: "collection" as const,
  saleId: "sale",
  retail: true,
  method: "POS" as const,
  amountMinor: "250",
};
const row = {
  id: "operation",
  businessId: "a",
  actorId: "actor",
  requestId: "request",
  command,
  status: "PREPARED",
  resultId: null,
  createdAt: "2026-12-09T10:00:00Z",
};
const journal = {
  businessId: "a",
  actorId: "actor",
  operation: null,
  completed: [],
  blockedByOtherDomain: false,
};
describe("sales recovery client", () => {
  it("rejects foreign actors and invalid result status", () => {
    expect(() => parseSalesRecovery(row, "b", "actor")).toThrow();
    expect(() => parseSalesRecovery(row, "a", "foreign")).toThrow();
    expect(() =>
      parseSalesRecovery({ ...row, status: "COMPLETED" }, "a", "actor"),
    ).toThrow();
  });
  it("does not dispatch while another financial operation is pending", async () => {
    const request = vi
      .fn()
      .mockResolvedValue({ ...journal, blockedByOtherDomain: true });
    await expect(
      submitSalesRecovery({ request }, "a", "actor", "request", command),
    ).rejects.toThrow("bekleyen");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("prepares a durable command and executes the same operation once", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(journal)
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({
        ...row,
        status: "COMPLETED",
        resultId: "charge",
      });
    await expect(
      submitSalesRecovery({ request }, "a", "actor", "request", command),
    ).resolves.toMatchObject({ resultId: "charge" });
    expect(request.mock.calls).toEqual([
      ["/businesses/a/financial/sales-recovery"],
      [
        "/businesses/a/financial/sales-recovery",
        "POST",
        { requestId: "request", command },
      ],
      ["/businesses/a/financial/sales-recovery/operation/execute", "POST"],
    ]);
  });
  it("does not execute an already completed key or cancel dispatched work", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(journal)
      .mockResolvedValueOnce({
        ...row,
        status: "COMPLETED",
        resultId: "charge",
      });
    await submitSalesRecovery({ request }, "a", "actor", "request", command);
    await expect(
      cancelSalesRecovery(
        { request },
        "a",
        "actor",
        parseSalesRecovery({ ...row, status: "DISPATCHED" }, "a", "actor"),
      ),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("reads completed records without replay", async () => {
    const request = vi.fn().mockResolvedValue({
      ...journal,
      completed: [{ ...row, status: "COMPLETED", resultId: "charge" }],
    });
    await expect(
      readSalesRecovery({ request }, "a", "actor"),
    ).resolves.toMatchObject({
      pending: null,
      completed: [{ resultId: "charge" }],
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

it("preserves staff payment identity and exact amount across journal dispatch", async () => {
  const { submitStaffRecovery } = await import("./sales-recovery");
  const payment = {
    kind: "payment" as const,
    earningId: "earning",
    amountMinor: "250",
    method: "CASH" as const,
    reference: "REF-1",
  };
  const command = {
    kind: "staff-payment",
    staffId: "staff",
    earningId: "earning",
    amountMinor: "250",
    method: "CASH",
    reference: "REF-1",
  };
  const prepared = { ...row, command };
  const request = vi
    .fn()
    .mockResolvedValueOnce(journal)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce({
      ...prepared,
      status: "COMPLETED",
      resultId: "foreign",
    });
  await expect(
    submitStaffRecovery({ request }, "a", "actor", "staff", "request", payment),
  ).rejects.toThrow("result mismatch");
  expect(request).toHaveBeenCalledTimes(3);
});
it("checks exact staff payment result and reuses provided bonus key", async () => {
  const { submitStaffRecovery } = await import("./sales-recovery");
  const payment = {
    kind: "payment" as const,
    earningId: "earning",
    amountMinor: "250",
    method: "CASH" as const,
    reference: "REF-1",
  };
  const staffCommand = {
    kind: "staff-payment",
    staffId: "staff",
    earningId: "earning",
    amountMinor: "250",
    method: "CASH",
    reference: "REF-1",
  };
  const prepared = { ...row, command: staffCommand };
  const request = vi
    .fn()
    .mockResolvedValueOnce(journal)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce({
      ...prepared,
      status: "COMPLETED",
      resultId: "earning",
    });
  await expect(
    submitStaffRecovery({ request }, "a", "actor", "staff", "request", payment),
  ).resolves.toMatchObject({ resultId: "earning" });
  expect(request.mock.calls[1]).toEqual([
    "/businesses/a/financial/sales-recovery",
    "POST",
    { requestId: "request", command: staffCommand },
  ]);
  await expect(
    submitStaffRecovery({ request }, "a", "actor", "staff", "different", {
      kind: "bonus",
      amountMinor: "100",
      reason: "Prim",
      requestId: "original",
    }),
  ).rejects.toThrow("key mismatch");
  expect(request).toHaveBeenCalledTimes(3);
});
