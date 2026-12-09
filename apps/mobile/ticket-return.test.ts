import { describe, expect, it, vi } from "vitest";
import {
  parseRefundEvidence,
  validateReturn,
  writeTicketReturn,
} from "./ticket-return";
const scope = { businessId: "a", ticketId: "ticket", retail: true as const };
const source = {
  businessId: "a",
  ticketId: "ticket",
  currency: "TRY",
  unpaidMinor: "100",
  ticket: {
    id: "ticket",
    businessId: "a",
    appointmentId: null,
    currency: "TRY",
    lines: [
      {
        position: 1,
        kind: "PRODUCT",
        label: "Ürün",
        quantity: 2,
        returnedQuantity: 1,
        unitAmountMinor: "250",
      },
    ],
  },
  charges: [
    {
      id: "charge",
      method: "POS",
      collectedMinor: "400",
      refundedMinor: "200",
      refundableMinor: "200",
    },
  ],
};
const command = {
  requestId: "return",
  position: 1,
  quantity: 1,
  restock: true,
  reason: "İade",
  allocations: [{ originalEntryId: "charge", amountMinor: "150" }],
};
describe("refund evidence and allocation", () => {
  it("separates actual refund from unpaid cancellation", () => {
    expect(
      validateReturn(parseRefundEvidence(source, scope, "ticket"), command),
    ).toEqual({ refundMinor: "150", waivedMinor: "100" });
  });
  it("rejects excessive quantities, overrefunds and unpaid cancellation", () => {
    const evidence = parseRefundEvidence(source, scope, "ticket");
    expect(() =>
      validateReturn(evidence, { ...command, quantity: 2 }),
    ).toThrow();
    expect(() =>
      validateReturn(evidence, {
        ...command,
        allocations: [{ originalEntryId: "charge", amountMinor: "201" }],
      }),
    ).toThrow();
    expect(() =>
      validateReturn(evidence, { ...command, allocations: [] }),
    ).toThrow();
  });
  it("rejects foreign charge evidence and inconsistent refundable totals", () => {
    expect(() =>
      parseRefundEvidence({ ...source, businessId: "b" }, scope, "ticket"),
    ).toThrow();
    expect(() =>
      parseRefundEvidence(
        {
          ...source,
          charges: [{ ...source.charges[0], refundableMinor: "201" }],
        },
        scope,
        "ticket",
      ),
    ).toThrow();
  });
  it("sends one exact return and checks the scoped receipt", async () => {
    const request = vi.fn().mockResolvedValue({
      id: "return-id",
      businessId: "a",
      ticketId: "foreign",
      position: 1,
      quantity: 1,
      restocked: true,
      waivedMinor: "100",
    });
    await expect(
      writeTicketReturn({ request }, "a", "ticket", command, "100"),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
