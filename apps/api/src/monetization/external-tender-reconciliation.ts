export interface TenderTotals {
  businessId: string;
  currency: string;
  method: "POS" | "BANK_TRANSFER";
  start: Date;
  end: Date;
  collectedMinor: bigint;
  refundedMinor: bigint;
}

export interface ExternalTenderEvidence extends TenderTotals {
  evidenceId: string;
  coverage: "COMPLETE" | "PARTIAL" | "UNKNOWN";
  basis: "GROSS_TRANSACTIONS" | "NET_SETTLEMENT" | "UNKNOWN";
}

// Compare independently obtained gross transaction totals, not bank
// settlement net of fees. TOTALS_MATCH is not a transaction-level match.
// Cash drawer balances use the existing cash shift reconciliation instead.
// Caller must authorize tenant, verify evidence provenance and coverage,
// and derive both inputs using the same half-open interval [start, end).
export function reconcileExternalTender(
  ledger: TenderTotals,
  observation: ExternalTenderEvidence | null,
) {
  const validScope = (scope: TenderTotals) =>
    typeof scope.businessId === "string" &&
    scope.businessId.length > 0 &&
    /^[A-Z]{3}$/.test(scope.currency) &&
    ["POS", "BANK_TRANSFER"].includes(scope.method) &&
    Number.isFinite(scope.start.getTime()) &&
    Number.isFinite(scope.end.getTime()) &&
    scope.start < scope.end;
  const validAmount = (amount: bigint) =>
    typeof amount === "bigint" && amount >= 0n;
  if (
    !validScope(ledger) ||
    !validAmount(ledger.collectedMinor) ||
    !validAmount(ledger.refundedMinor)
  )
    throw new RangeError("Invalid ledger reconciliation input");
  if (observation === null)
    return { status: "MISSING_EVIDENCE" };
  if (
    !validScope(observation) ||
    observation.businessId !== ledger.businessId ||
    observation.currency !== ledger.currency ||
    observation.method !== ledger.method ||
    observation.start.getTime() !== ledger.start.getTime() ||
    observation.end.getTime() !== ledger.end.getTime() ||
    typeof observation.evidenceId !== "string" ||
    !observation.evidenceId.trim() ||
    !validAmount(observation.collectedMinor) ||
    !validAmount(observation.refundedMinor)
  )
    throw new RangeError("Invalid or mismatched external evidence");
  if (
    observation.coverage !== "COMPLETE" ||
    observation.basis !== "GROSS_TRANSACTIONS"
  )
    return { status: "INSUFFICIENT_EVIDENCE" };
  const collectionVarianceMinor =
    observation.collectedMinor - ledger.collectedMinor;
  const refundVarianceMinor =
    observation.refundedMinor - ledger.refundedMinor;
  return {
    status:
      collectionVarianceMinor === 0n && refundVarianceMinor === 0n
        ? "TOTALS_MATCH"
        : "REVIEW_REQUIRED",
    evidenceId: observation.evidenceId,
    collectionVarianceMinor,
    refundVarianceMinor,
    netVarianceMinor: collectionVarianceMinor - refundVarianceMinor,
  };
}
