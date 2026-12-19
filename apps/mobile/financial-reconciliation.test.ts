import { describe, expect, it, vi } from "vitest";
import { financialReconciliation } from "@beauty-platform/types";
import {
  parseRevenueSummary,
  parseComparison,
  compareTender,
  type ComparisonInput,
} from "./financial-reconciliation";
const summary = {
  businessId: "a",
  days: 30,
  start: "2026-11-09",
  endExclusive: "2026-12-09",
  timezone: "Europe/Istanbul",
  coverage: "RECORDED_LEDGER_ONLY",
  fullHistoryPossible: true,
  status: "AVAILABLE",
  totals: [
    {
      currency: "TRY",
      grossRevenueMinor: "9007199254740993",
      refundsMinor: "1",
      commissionMinor: "2",
      platformFeeMinor: "3",
      netRevenueMinor: "9007199254740987",
      count: "4",
    },
  ],
};
const input: ComparisonInput = {
  day: "2026-12-08",
  currency: "TRY",
  method: "POS",
  coverage: "COMPLETE",
  basis: "GROSS_TRANSACTIONS",
  collectedMinor: "1100",
  refundedMinor: "200",
  evidenceId: "receipt-1",
};
const comparison = {
  businessId: "a",
  currency: "TRY",
  day: input.day,
  method: input.method,
  timezone: "Europe/Istanbul",
  evidence: "OPERATOR_ENTERED_UNVERIFIED",
  status: "REVIEW_REQUIRED",
  ledgerCollectedMinor: "1000",
  ledgerRefundedMinor: "100",
  unknownTenderCount: "0",
  observedCollectedMinor: "1100",
  observedRefundedMinor: "200",
  collectionVarianceMinor: "100",
  refundVarianceMinor: "100",
};
describe("financial reconciliation", () => {
  it("keeps external comparisons closed-day only and resets every observed amount on day or tender change", () => {
    const {
      canCompareManualTenderDay,
      changeManualTenderForm,
      emptyManualTenderForm,
      prepareManualTenderComparison,
    } = financialReconciliation;
    const completed = "2026-12-08";
    const form = {
      ...emptyManualTenderForm(completed),
      coverage: "COMPLETE",
      basis: "GROSS_TRANSACTIONS",
      evidenceId: "receipt",
      collected: "11",
      refunded: "0",
    } as const;
    expect(canCompareManualTenderDay(completed, completed)).toBe(true);
    expect(canCompareManualTenderDay("2026-12-09", completed)).toBe(false);
    expect(canCompareManualTenderDay("2026-02-30", completed)).toBe(false);
    expect(() =>
      prepareManualTenderComparison({ ...form, day: "2026-12-09" }, completed),
    ).toThrow();
    expect(prepareManualTenderComparison(form, completed).collectedMinor).toBe(
      "1100",
    );
    expect(changeManualTenderForm(form, "day", "2026-12-07")).toEqual(
      emptyManualTenderForm("2026-12-07"),
    );
    expect(changeManualTenderForm(form, "method", "BANK_TRANSFER")).toEqual(
      emptyManualTenderForm(completed, "BANK_TRANSFER"),
    );
    expect(changeManualTenderForm(form, "day", completed)).toBe(form);
    expect(changeManualTenderForm(form, "collected", "12")).toEqual({
      ...form,
      collected: "12",
    });
  });
  it("builds identical exact manual TRY amounts on mobile and web, requiring explicit zero", () => {
    const form = {
      day: " 2026-12-08 ",
      method: "BANK_TRANSFER",
      coverage: "COMPLETE",
      basis: "GROSS_TRANSACTIONS",
      evidenceId: "  slip-1  ",
      collected: "1234,56",
      refunded: "0",
    } as const;
    expect(financialReconciliation.prepareManualTenderComparison(form)).toEqual(
      {
        day: "2026-12-08",
        currency: "TRY",
        method: "BANK_TRANSFER",
        coverage: "COMPLETE",
        basis: "GROSS_TRANSACTIONS",
        evidenceId: "slip-1",
        collectedMinor: "123456",
        refundedMinor: "0",
      },
    );
    expect(() =>
      financialReconciliation.prepareManualTenderComparison({
        ...form,
        refunded: "",
      }),
    ).toThrow();
    expect(() =>
      financialReconciliation.prepareManualTenderComparison({
        ...form,
        collected: "-1",
      }),
    ).toThrow();
    expect(() =>
      financialReconciliation.prepareManualTenderComparison({
        ...form,
        collected: "1,234",
      }),
    ).toThrow();
  });
  it("preserves exact amounts and rejects false net totals and tenant mismatch", () => {
    expect(parseRevenueSummary(summary, "a").totals[0]?.netRevenueMinor).toBe(
      "9007199254740987",
    );
    expect(() => parseRevenueSummary(summary, "b")).toThrow();
    expect(() =>
      parseRevenueSummary(
        {
          ...summary,
          totals: [{ ...summary.totals[0], netRevenueMinor: "0" }],
        },
        "a",
      ),
    ).toThrow();
  });
  it("detects offsetting differences despite equal net amounts", () => {
    expect(parseComparison(comparison, "a", input).status).toBe(
      "REVIEW_REQUIRED",
    );
    expect(() =>
      parseComparison(
        { ...comparison, status: "MANUAL_TOTALS_EQUAL" },
        "a",
        input,
      ),
    ).toThrow();
  });
  it("rejects a verified claim for manually entered evidence", () => {
    expect(() =>
      parseComparison({ ...comparison, evidence: "VERIFIED" }, "a", input),
    ).toThrow();
    expect(() => parseComparison(comparison, "foreign", input)).toThrow();
  });
  it("does not compare net settlement as gross and sends only one preview request", async () => {
    const partial = { ...input, basis: "NET_SETTLEMENT" as const };
    const request = vi.fn().mockResolvedValue({
      ...comparison,
      status: "INSUFFICIENT_EVIDENCE",
      collectionVarianceMinor: null,
      refundVarianceMinor: null,
    });
    await expect(
      compareTender({ request }, "a", partial),
    ).resolves.toMatchObject({ status: "INSUFFICIENT_EVIDENCE" });
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/external-tender-comparison",
      "POST",
      partial,
    );
  });
});
