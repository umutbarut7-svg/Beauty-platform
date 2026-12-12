import { describe, expect, it, vi } from "vitest";
import {
  compareSignedTender,
  parseComparison,
  signedTenderMethods,
} from "./signed-tender.js";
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
  unknownTenderCount: "0",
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
  it("does not report matching totals when in-scope entries lack a tender", () => {
    const incomplete = {
      ...r,
      observedCollectedMinor: r.ledgerCollectedMinor,
      observedRefundedMinor: r.ledgerRefundedMinor,
      unknownTenderCount: "1",
      status: "INSUFFICIENT_EVIDENCE",
      collectionVarianceMinor: null,
      refundVarianceMinor: null,
      netVarianceMinor: null,
    };
    expect(parseComparison(incomplete, "b", scope, "e")).toMatchObject({
      status: "INSUFFICIENT_EVIDENCE",
      unknownTenderCount: "1",
    });
    expect(() =>
      parseComparison(
        { ...incomplete, status: "TOTALS_MATCH" },
        "b",
        scope,
        "e",
      ),
    ).toThrow("Inconsistent comparison");
  });
  it("withholds matching totals when an older receipt omits tender classification", () => {
    const legacyMatch = {
      ...r,
      unknownTenderCount: undefined,
      observedCollectedMinor: r.ledgerCollectedMinor,
      observedRefundedMinor: r.ledgerRefundedMinor,
      status: "TOTALS_MATCH",
      collectionVarianceMinor: "0",
      refundVarianceMinor: "0",
      netVarianceMinor: "0",
    };
    expect(parseComparison(legacyMatch, "b", scope, "e")).toMatchObject({
      status: "INSUFFICIENT_EVIDENCE",
      unknownTenderCount: null,
      collectionVarianceMinor: null,
      refundVarianceMinor: null,
      netVarianceMinor: null,
    });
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

it("sends only the canonical summary shape and rejects extra bank details before transport", async () => {
  const request = vi.fn().mockResolvedValue(r);
  const evidence = {
    version: "ORZELL_TENDER_TOTALS_V1",
    evidenceId: r.evidenceId,
    signerId: r.signerId,
    businessId: r.businessId,
    method: r.method,
    currency: r.currency,
    start: r.start,
    end: r.end,
    issuedAt: r.issuedAt,
    coverage: r.coverage,
    basis: r.basis,
    collectedMinor: "110",
    refundedMinor: "5",
    signature: "A".repeat(86),
  };
  for (const invalid of [
    { ...evidence, bankStatement: "must stay local" },
    { ...evidence, collectedMinor: { privateDetail: "must stay local" } },
  ]) {
    await expect(
      compareSignedTender({ request }, "b", scope, JSON.stringify(invalid)),
    ).rejects.toThrow("Invalid evidence fields");
  }
  expect(request).not.toHaveBeenCalled();
  await expect(
    compareSignedTender({ request }, "b", scope, JSON.stringify(evidence)),
  ).resolves.toMatchObject({ netVarianceMinor: "15" });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/businesses/b/financial/signed-tender/compare",
    "POST",
    { ...scope, evidence },
  );
});

it("exposes only methods backed by configured signers", async () => {
  const request = vi.fn();
  request.mockResolvedValueOnce({ businessId: "b", enabled: true });
  request.mockResolvedValueOnce({
    businessId: "b",
    enabled: true,
    methods: ["BANK_TRANSFER"],
  });
  request.mockResolvedValueOnce({
    businessId: "b",
    enabled: true,
    methods: ["POS", "POS"],
  });
  await expect(signedTenderMethods({ request }, "b")).resolves.toEqual([
    "POS",
    "BANK_TRANSFER",
  ]);
  await expect(signedTenderMethods({ request }, "b")).resolves.toEqual([
    "BANK_TRANSFER",
  ]);
  await expect(signedTenderMethods({ request }, "b")).rejects.toThrow(
    "Invalid availability receipt",
  );
});
