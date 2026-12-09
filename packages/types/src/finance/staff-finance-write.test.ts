import { describe, it, expect } from "vitest";
import {
  prepareStaffFinance,
  type StaffReport,
  type Earning,
} from "./staff-finance.js";
const report: StaffReport = {
  month: "2026-12",
  timezone: "Europe/Istanbul",
  canManage: true,
  rows: [
    {
      staffId: "s",
      name: "Staff",
      isActive: true,
      scheduled: 1,
      completed: 1,
      cancelled: 0,
      noShow: 0,
      currentRate: 2500,
      posted: [],
      totals: [],
    },
  ],
};
const earning: Earning = {
  id: "e",
  appointmentId: null,
  amountMinor: "12550",
  currency: "TRY",
  reason: "Bonus",
  createdAt: "2026-12-09T10:00:00Z",
  payment: null,
};
const history = {
  currency: "TRY",
  items: [earning],
  candidates: [
    { id: "a", label: "Service", completedAt: "2026-12-09T10:00:00Z" },
  ],
  nextCursor: null,
};
describe("staff finance preparation", () => {
  it("uses exact basis points and minor units", () => {
    expect(
      prepareStaffFinance(report, "s", history, {
        kind: "rate",
        percent: "25,75",
        reason: " New ",
      }),
    ).toEqual({
      kind: "staff-rate",
      staffId: "s",
      basisPoints: 2575,
      reason: "New",
    });
    expect(
      prepareStaffFinance(report, "s", history, {
        kind: "bonus",
        amount: "125,50",
        reason: "Bonus",
      }),
    ).toMatchObject({ amountMinor: "12550" });
    expect(() =>
      prepareStaffFinance(report, "s", history, {
        kind: "rate",
        percent: "100,01",
        reason: "New",
      }),
    ).toThrow();
  });
  it("requires scoped candidate and management permission", () => {
    expect(
      prepareStaffFinance(report, "s", history, {
        kind: "commission",
        appointmentId: "a",
      }),
    ).toMatchObject({ appointmentId: "a" });
    expect(() =>
      prepareStaffFinance(report, "s", history, {
        kind: "commission",
        appointmentId: "foreign",
      }),
    ).toThrow();
    expect(() =>
      prepareStaffFinance({ ...report, canManage: false }, "s", history, {
        kind: "commission",
        appointmentId: "a",
      }),
    ).toThrow();
    expect(() =>
      prepareStaffFinance(report, "foreign", history, {
        kind: "commission",
        appointmentId: "a",
      }),
    ).toThrow();
  });
  it("binds payment to full unpaid earning amount and normalizes reference", () => {
    const input = {
      kind: "payment" as const,
      earningId: "e",
      method: "BANK_TRANSFER" as const,
      reference: " ab-1 ",
    };
    expect(prepareStaffFinance(report, "s", history, input)).toEqual({
      kind: "staff-payment",
      staffId: "s",
      earningId: "e",
      amountMinor: "12550",
      method: "BANK_TRANSFER",
      reference: "AB-1",
    });
    expect(() =>
      prepareStaffFinance(
        report,
        "s",
        {
          ...history,
          items: [
            {
              ...earning,
              payment: { method: "CASH", reference: "PAID", actorId: "u" },
            },
          ],
        },
        input,
      ),
    ).toThrow();
    expect(() =>
      prepareStaffFinance(report, "s", { ...history, currency: "USD" }, input),
    ).toThrow();
  });
});
