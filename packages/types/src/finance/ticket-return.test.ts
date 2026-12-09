import { describe, it, expect, vi } from "vitest";
import {
  parseRefundEvidence,
  validateReturn,
  readRefundEvidence,
  type ReturnCommand,
} from "./ticket-return.js";
const scope = { businessId: "b", ticketId: "t", retail: true as const };
const raw = {
  businessId: "b",
  ticketId: "t",
  currency: "TRY",
  unpaidMinor: "3000",
  ticket: {
    id: "t",
    businessId: "b",
    appointmentId: null,
    currency: "TRY",
    lines: [
      {
        position: 1,
        kind: "PRODUCT",
        label: "Product",
        quantity: 2,
        returnedQuantity: 0,
        unitAmountMinor: "10000",
      },
    ],
  },
  charges: [
    {
      id: "cash",
      method: "CASH",
      collectedMinor: "4000",
      refundedMinor: "0",
      refundableMinor: "4000",
    },
    {
      id: "pos",
      method: "POS",
      collectedMinor: "13000",
      refundedMinor: "0",
      refundableMinor: "13000",
    },
  ],
};
const command: ReturnCommand = {
  requestId: "r",
  position: 1,
  quantity: 1,
  restock: true,
  reason: "Returned",
  allocations: [
    { originalEntryId: "cash", amountMinor: "4000" },
    { originalEntryId: "pos", amountMinor: "3000" },
  ],
};
describe("shared return allocation", () => {
  it("balances split refund and unpaid cancellation exactly", () => {
    expect(
      validateReturn(parseRefundEvidence(raw, scope, "t"), command),
    ).toEqual({ refundMinor: "7000", waivedMinor: "3000" });
  });
  it("rejects excess refund, unpaid balance, duplicate allocations and excess quantity", () => {
    const e = parseRefundEvidence(raw, scope, "t");
    expect(() =>
      validateReturn(e, {
        ...command,
        allocations: [{ originalEntryId: "cash", amountMinor: "4001" }],
      }),
    ).toThrow();
    expect(() => validateReturn(e, { ...command, allocations: [] })).toThrow();
    expect(() =>
      validateReturn(e, {
        ...command,
        allocations: [command.allocations[0]!, command.allocations[0]!],
      }),
    ).toThrow();
    expect(() => validateReturn(e, { ...command, quantity: 3 })).toThrow();
  });
  it("rejects foreign evidence and mismatched refund balances", async () => {
    expect(() =>
      parseRefundEvidence({ ...raw, businessId: "other" }, scope, "t"),
    ).toThrow();
    expect(() =>
      parseRefundEvidence(
        { ...raw, charges: [{ ...raw.charges[0], refundableMinor: "1" }] },
        scope,
        "t",
      ),
    ).toThrow();
    const request = vi.fn();
    await expect(
      readRefundEvidence({ request }, scope, "foreign"),
    ).rejects.toThrow("scope");
    expect(request).not.toHaveBeenCalled();
  });
  it("allows pure unpaid cancellation without refund allocations when covered", () => {
    const e = parseRefundEvidence({ ...raw, unpaidMinor: "10000" }, scope, "t");
    expect(
      validateReturn(e, { ...command, allocations: [], restock: false }),
    ).toEqual({ refundMinor: "0", waivedMinor: "10000" });
  });
});
