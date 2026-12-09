import { describe, expect, it, vi } from "vitest";
import { compareSignedTender, parseComparison } from "./signed-tender.js";
const scope = { day: "2026-12-01", method: "POS" as const };
const r = {
  businessId: "b",
  ...scope,
  currency: "TRY",
  timezone: "UTC",
  evidenceId: "e",
  signerId: "signer",
  start: "2026-12-01T00:00:00.000Z",
  end: "2026-12-02T00:00:00.000Z",
  issuedAt: "2026-12-02T00:00:00.000Z",
  comparedAt: "2026-12-03T00:00:00.000Z",
  coverage: "COMPLETE",
  basis: "GROSS_TRANSACTIONS",
  provenance: "CONFIGURED_SIGNER_SIGNATURE_VERIFIED",
  transactionLevelVerified: false,
  persisted: false,
  ledgerCollectedMinor: "100",
  ledgerRefundedMinor: "10",
  observedCollectedMinor: "110",
  observedRefundedMinor: "5",
  status: "REVIEW_REQUIRED",
  collectionVarianceMinor: "10",
  refundVarianceMinor: "-5",
  netVarianceMinor: "15",
};
describe("signed tender comparison receipt", () => {
  it("recomputes signed differences and refuses transaction verification claims", () => {
    expect(parseComparison(r, "b", scope, "e").netVarianceMinor).toBe("15");
    expect(() =>
      parseComparison({ ...r, netVarianceMinor: "5" }, "b", scope, "e"),
    ).toThrow();
    expect(() =>
      parseComparison(
        { ...r, transactionLevelVerified: true },
        "b",
        scope,
        "e",
      ),
    ).toThrow();
  });
  it("does not treat net settlement or partial coverage as gross reconciliation", () => {
    expect(
      parseComparison(
        {
          ...r,
          basis: "NET_SETTLEMENT",
          status: "INSUFFICIENT_EVIDENCE",
          collectionVarianceMinor: null,
          refundVarianceMinor: null,
          netVarianceMinor: null,
        },
        "b",
        scope,
        "e",
      ).status,
    ).toBe("INSUFFICIENT_EVIDENCE");
    expect(() =>
      parseComparison({ ...r, coverage: "PARTIAL" }, "b", scope, "e"),
    ).toThrow();
  });
  it("returns exactly three null differences for insufficient evidence and rejects omitted fields", () => {
    const partial = {
      ...r,
      coverage: "PARTIAL",
      status: "INSUFFICIENT_EVIDENCE",
      collectionVarianceMinor: null,
      refundVarianceMinor: null,
      netVarianceMinor: null,
    };
    expect(parseComparison(partial, "b", scope, "e")).toMatchObject({
      collectionVarianceMinor: null,
      refundVarianceMinor: null,
      netVarianceMinor: null,
    });
    expect(() =>
      parseComparison(
        { ...partial, collectionVarianceMinor: undefined },
        "b",
        scope,
        "e",
      ),
    ).toThrow("Inconsistent comparison");
  });
  it("does not send another tenant evidence", async () => {
    const request = vi.fn();
    await expect(
      compareSignedTender(
        { request },
        "b",
        scope,
        JSON.stringify({ businessId: "other", method: "POS", evidenceId: "e" }),
      ),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
