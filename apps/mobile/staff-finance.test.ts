import { describe, expect, it, vi } from "vitest";
import {
  parseStaffReport,
  readEarnings,
  writeStaffCommand,
} from "./staff-finance";
const earning = {
  id: "earning",
  businessId: "a",
  staffId: "staff",
  appointmentId: null,
  currency: "TRY",
  amountMinor: "250",
  reason: "Prim",
  createdAt: "2026-12-09T10:00:00Z",
  payment: null,
};
describe("staff finance", () => {
  it("keeps posted earnings separate from estimates and currencies", () => {
    const report = {
      businessId: "a",
      month: "2026-12",
      timezone: "Europe/Istanbul",
      canManage: false,
      rows: [
        {
          staffId: "staff",
          name: "Ada",
          isActive: true,
          scheduled: 2,
          completed: 1,
          cancelled: 0,
          noShow: 0,
          currentRate: null,
          posted: [
            {
              staffId: "staff",
              currency: "TRY",
              accruedMinor: "250",
              paidMinor: "0",
              unpaidMinor: "250",
              productMinor: "0",
            },
          ],
          totals: [
            {
              currency: "EUR",
              completedServiceMinor: "1000",
              commissionPreviewMinor: "100",
              withoutRate: 0,
            },
          ],
        },
      ],
    };
    expect(parseStaffReport(report, "a").rows[0]).toMatchObject({
      posted: [{ currency: "TRY" }],
      totals: [{ currency: "EUR" }],
    });
    expect(() => parseStaffReport(report, "b")).toThrow();
    expect(() => parseStaffReport(report, "a", "2026-11")).toThrow();
  });
  it("rejects cross-staff earnings and duplicate cursors", async () => {
    const request = vi.fn().mockResolvedValue({
      businessId: "a",
      staffId: "staff",
      currency: "TRY",
      candidates: [],
      items: [{ ...earning, staffId: "other" }],
      nextCursor: null,
    });
    await expect(readEarnings({ request }, "a", "staff")).rejects.toThrow(
      "scope",
    );
    request.mockResolvedValue({
      businessId: "a",
      staffId: "staff",
      currency: "TRY",
      candidates: [],
      items: [earning, earning],
      nextCursor: null,
    });
    await expect(readEarnings({ request }, "a", "staff")).rejects.toThrow(
      "cursor",
    );
  });
  it("requires an exact payment receipt from the same operator", async () => {
    const command = {
      kind: "payment" as const,
      earningId: "earning",
      amountMinor: "250",
      method: "CASH" as const,
      reference: "REC-1",
    };
    const payment = {
      method: "CASH",
      reference: "REC-1",
      actorId: "operator",
      drawerId: "drawer",
      createdAt: earning.createdAt,
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ...earning, payment })
      .mockResolvedValueOnce({
        ...earning,
        payment: { ...payment, actorId: "other" },
      });
    await writeStaffCommand({ request }, "a", "staff", "operator", command);
    await expect(
      writeStaffCommand({ request }, "a", "staff", "operator", command),
    ).rejects.toThrow("receipt mismatch");
    expect(request.mock.calls).toEqual(
      Array(2).fill([
        "/businesses/a/financial/staff-performance/staff/earnings/earning/payment",
        "POST",
        { method: "CASH", reference: "REC-1" },
      ]),
    );
  });
  it("does not retry failed bonus writes", async () => {
    const request = vi.fn().mockRejectedValue(new Error("network"));
    await expect(
      writeStaffCommand({ request }, "a", "staff", "operator", {
        kind: "bonus",
        amountMinor: "250",
        reason: "Prim",
        requestId: "bonus",
      }),
    ).rejects.toThrow("network");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
