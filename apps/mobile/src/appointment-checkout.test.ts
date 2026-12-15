import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@beauty-platform/types";
import { readAppointmentCheckout } from "../appointment-collection";

const scope = { businessId: "salon", appointmentId: "appointment" };
const actorId = "cashier";
const base = "/businesses/salon/financial";
const journal = {
  businessId: scope.businessId,
  actorId,
  operation: null,
  completed: [],
  blockedByOtherDomain: true,
};
const snapshot = {
  ...scope,
  remainingMinor: "12500",
  currency: "TRY",
  items: [],
};

function fixture(recovery: () => unknown) {
  return vi.fn(async (path: string) => {
    switch (path) {
      case base + "/appointments/appointment/collection":
        return snapshot;
      case base + "/appointments/appointment/ticket":
        return { ticket: null };
      case base + "/sales-recovery":
        return recovery();
      default:
        throw new Error("Unexpected checkout request");
    }
  });
}

describe("completed appointment checkout", () => {
  it("loads the appointment and recovery in one read-only entry and retains a pending cash block", async () => {
    const request = fixture(() => journal);
    const checkout = await readAppointmentCheckout(
      { request } as never,
      scope,
      actorId,
    );
    expect(checkout.collection).toEqual({
      remainingMinor: "12500",
      currency: "TRY",
      items: [],
      ticket: null,
    });
    expect(checkout.journal?.blockedByOtherDomain).toBe(true);
    expect(request.mock.calls).toEqual([
      [base + "/appointments/appointment/collection"],
      [base + "/sales-recovery"],
      [base + "/appointments/appointment/ticket"],
    ]);
  });

  it("keeps readable receipts available when recovery is denied or bound to another actor", async () => {
    for (const recovery of [
      () => {
        throw new ApiError(403);
      },
      () => ({ ...journal, actorId: "someone-else" }),
    ]) {
      const request = fixture(recovery);
      await expect(
        readAppointmentCheckout({ request } as never, scope, actorId),
      ).resolves.toMatchObject({
        collection: { remainingMinor: "12500" },
        journal: null,
      });
    }
  });

  it("propagates expired authentication instead of opening a read-only checkout", async () => {
    const request = fixture(() => {
      throw new ApiError(401);
    });
    await expect(
      readAppointmentCheckout({ request } as never, scope, actorId),
    ).rejects.toMatchObject({ status: 401 });
  });
});
