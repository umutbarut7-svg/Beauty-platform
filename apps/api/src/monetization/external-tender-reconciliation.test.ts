import { describe, expect, it } from "vitest";
import {
  reconcileExternalTender,
  type ExternalTenderEvidence,
  type TenderTotals,
} from "./external-tender-reconciliation.js";

const ledger: TenderTotals = {
  businessId: "a",
  currency: "TRY",
  method: "POS",
  start: new Date("2026-12-01T00:00:00Z"),
  end: new Date("2026-12-02T00:00:00Z"),
  collectedMinor: 1000n,
  refundedMinor: 100n,
};
const evidence: ExternalTenderEvidence = {
  ...ledger,
  evidenceId: "batch-1",
  coverage: "COMPLETE",
  basis: "GROSS_TRANSACTIONS",
};

describe("external tender reconciliation", () => {
  it("matches gross transaction totals only", () => {
    expect(reconcileExternalTender(ledger, evidence)).toMatchObject({
      status: "TOTALS_MATCH",
      collectionVarianceMinor: 0n,
      refundVarianceMinor: 0n,
    });
  });

  it("detects offsetting errors even when net totals match", () => {
    expect(
      reconcileExternalTender(ledger, {
        ...evidence,
        collectedMinor: 1100n,
        refundedMinor: 200n,
      }),
    ).toMatchObject({
      status: "REVIEW_REQUIRED",
      collectionVarianceMinor: 100n,
      refundVarianceMinor: 100n,
      netVarianceMinor: 0n,
    });
  });

  it("distinguishes missing and incomplete evidence", () => {
    expect(reconcileExternalTender(ledger, null).status).toBe(
      "MISSING_EVIDENCE",
    );
    expect(
      reconcileExternalTender(ledger, { ...evidence, coverage: "PARTIAL" })
        .status,
    ).toBe("INSUFFICIENT_EVIDENCE");
  });

  it("does not compare fee-adjusted settlements to gross receipts", () => {
    expect(
      reconcileExternalTender(ledger, {
        ...evidence,
        basis: "NET_SETTLEMENT",
      }).status,
    ).toBe("INSUFFICIENT_EVIDENCE");
  });

  it("rejects mismatched tenant, currency, method or period", () => {
    const changes: Partial<ExternalTenderEvidence>[] = [
      { businessId: "b" },
      { currency: "USD" },
      { method: "BANK_TRANSFER" },
      { end: new Date("2026-12-03T00:00:00Z") },
    ];
    for (const change of changes) {
      expect(() =>
        reconcileExternalTender(ledger, { ...evidence, ...change }),
      ).toThrow(RangeError);
    }
  });

  it("handles large integer amounts without loss of precision", () => {
    const large = { ...ledger, collectedMinor: 9_007_199_254_740_993n };
    expect(
      reconcileExternalTender(large, {
        ...evidence,
        collectedMinor: large.collectedMinor + 1n,
      }),
    ).toMatchObject({
      status: "REVIEW_REQUIRED",
      collectionVarianceMinor: 1n,
    });
  });

  it("rejects negative amounts and empty evidence identifiers", () => {
    for (const change of [{ refundedMinor: -1n }, { evidenceId: " " }]) {
      expect(() =>
        reconcileExternalTender(ledger, { ...evidence, ...change }),
      ).toThrow(RangeError);
    }
  });
});
